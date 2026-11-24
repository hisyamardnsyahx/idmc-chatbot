"""Embeddings behind a small injectable interface.

Three providers:

- ``gemini`` (default) — :class:`GeminiEmbedder` via ``google-genai``.
- ``openai-compat`` — any ``/v1/embeddings`` endpoint such as Kenari
  (``https://kenari.id/v1``). Needs ``EMBED_BASE_URL``/``EMBED_API_KEY``
  (or the ``CHAT_*`` fallback).
- ``local`` — CPU embeddings via ``fastembed`` (no API key, no billing).
  Needs ``EMBED_MODEL`` set to a fastembed model, e.g.
  ``intfloat/multilingual-e5-small``.

Tests inject a fake via :func:`set_embedder` (or pass vectors straight
to the store layer).
"""

from __future__ import annotations

import logging
import re
import time
from typing import Any, Protocol

from ..core import config as config_mod
from ..core.errors import translate_provider_error

log = logging.getLogger("rag.pipeline.embed")


class Embedder(Protocol):
    def embed_query(self, query: str) -> list[float]: ...
    def embed_documents(self, texts: list[str]) -> list[list[float]]: ...


class GeminiEmbedder:
    """Batching + throttle + 429 retry wrapper around ``embed_content``."""

    def __init__(self) -> None:
        # One long-lived SDK client per embedder. A temporary
        # genai.Client() without a surviving reference can be garbage
        # collected mid-request, closing its httpx client under us.
        self._client_obj = None

    def _client(self):
        if self._client_obj is None:
            if not config_mod.settings.gemini_api_key:
                raise RuntimeError("GEMINI_API_KEY is missing — set it in .env")
            from google import genai

            self._client_obj = genai.Client(api_key=config_mod.settings.gemini_api_key)
        return self._client_obj

    @staticmethod
    def _is_v2() -> bool:
        return "embedding-2" in config_mod.settings.embed_model

    def _call(self, batch: list[str], kind: str) -> list[list[float]]:
        from google.genai import errors, types

        if self._is_v2():
            fmt = (
                (lambda t: f"task: search result | query: {t}")
                if kind == "query"
                else (lambda t: f"title: none | text: {t}")
            )
            contents: Any = [
                types.Content(parts=[types.Part.from_text(text=fmt(t))]) for t in batch
            ]
            req_config = None
        else:
            contents = batch
            req_config = types.EmbedContentConfig(
                task_type="RETRIEVAL_QUERY" if kind == "query" else "RETRIEVAL_DOCUMENT"
            )

        for attempt in range(1, config_mod.settings.max_429_retries + 1):
            started = time.monotonic()
            try:
                resp = self._client().models.embed_content(
                    model=config_mod.settings.embed_model, contents=contents, config=req_config
                )
                break
            except errors.ClientError as e:
                if getattr(e, "code", None) != 429 or attempt == config_mod.settings.max_429_retries:
                    raise translate_provider_error(e, operation="membuat embedding") from e
                m = re.search(r"retry in ([\d.]+)s", str(e))
                delay = float(m.group(1)) + 1 if m else 20.0 * attempt
                log.warning(
                    "Rate limited (429); sleeping %.0fs (attempt %d/%d)",
                    delay,
                    attempt,
                    config_mod.settings.max_429_retries,
                )
                time.sleep(delay)
            except errors.ServerError as e:
                raise translate_provider_error(e, operation="membuat embedding") from e
            except Exception as e:  # network/SDK failure — translate, never leak raw
                raise translate_provider_error(e, operation="membuat embedding") from e

        if kind != "query" and config_mod.settings.embed_rpm > 0:
            wait = len(batch) * 60 / config_mod.settings.embed_rpm - (time.monotonic() - started)
            if wait > 0:
                time.sleep(wait)
        return [e.values for e in resp.embeddings]

    def _embed_texts(self, texts: list[str], kind: str) -> list[list[float]]:
        vectors: list[list[float]] = []
        for i in range(0, len(texts), config_mod.settings.embed_batch):
            vectors.extend(self._call(texts[i : i + config_mod.settings.embed_batch], kind))
        if len(vectors) != len(texts):
            raise RuntimeError(f"Expected {len(texts)} embeddings, got {len(vectors)}.")
        return vectors

    def embed_query(self, query: str) -> list[float]:
        return self._embed_texts([query], "query")[0]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return self._embed_texts(texts, "document")


_embedder: Embedder = GeminiEmbedder()
_custom_embedder: Embedder | None = None
_openai_embed_clients: dict[tuple[str, str], object] = {}


def _cached_openai_embed_client(base_url: str, api_key: str):
    from openai import OpenAI

    key = (base_url.rstrip("/"), api_key or "x")
    client = _openai_embed_clients.get(key)
    if client is None:
        client = OpenAI(base_url=key[0], api_key=key[1])
        _openai_embed_clients[key] = client
    return client


class OpenAICompatEmbedder:
    """Embeddings via any OpenAI-compatible ``/v1/embeddings`` endpoint."""

    def __init__(
        self, model: str, base_url: str, api_key: str = "x", timeout_s: float = 60.0
    ) -> None:
        if not model:
            raise RuntimeError("EMBED_MODEL is missing — set it in .env")
        if not base_url:
            raise RuntimeError(
                "EMBED_BASE_URL (or CHAT_BASE_URL) is missing — set it in .env"
            )
        self._model = model
        self._client = _cached_openai_embed_client(base_url, api_key or "x")
        self._timeout_s = timeout_s

    def _embed_texts(self, texts: list[str]) -> list[list[float]]:
        vectors: list[list[float]] = []
        batch_size = max(1, config_mod.settings.embed_batch)
        for i in range(0, len(texts), batch_size):
            batch = texts[i : i + batch_size]
            resp = self._client.embeddings.create(
                model=self._model, input=batch, timeout=self._timeout_s
            )
            ordered = sorted(resp.data, key=lambda d: d.index)
            vectors.extend([list(d.embedding) for d in ordered])
        if len(vectors) != len(texts):
            raise RuntimeError(f"Expected {len(texts)} embeddings, got {len(vectors)}.")
        return vectors

    def embed_query(self, query: str) -> list[float]:
        return self._embed_texts([query])[0]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return self._embed_texts(texts)


class LocalEmbedder:
    """CPU embeddings via ``fastembed`` (no API key, no billing).

    Multilingual models (e.g. ``intfloat/multilingual-e5-small``) use the
    e5 ``query:``/``passage:`` prefixes. Instances are cached per model in
    :func:`_configured_embedder` so the ONNX weights load once per process.
    """

    def __init__(self, model: str) -> None:
        if not model or model.startswith("gemini"):
            raise RuntimeError(
                "EMBED_MODEL must be a fastembed model for EMBED_PROVIDER=local "
                "(e.g. intfloat/multilingual-e5-small) — set it in .env"
            )
        from fastembed import TextEmbedding

        self._model = model
        self._emb = TextEmbedding(model_name=model)

    def _embed_texts(self, texts: list[str], kind: str) -> list[list[float]]:
        # E5-family models expect "query: "/"passage: " prefixes; MiniLM and
        # other bi-encoders were not trained with them, so skip the prefix.
        if "e5" in self._model.lower():
            prefix = "query: " if kind == "query" else "passage: "
            docs = [prefix + t for t in texts]
        else:
            docs = list(texts)
        batch_size = max(1, config_mod.settings.embed_batch)
        vectors: list[list[float]] = []
        for emb in self._emb.embed(docs, batch_size=batch_size):
            vectors.append([float(v) for v in emb])
        if len(vectors) != len(texts):
            raise RuntimeError(f"Expected {len(texts)} embeddings, got {len(vectors)}.")
        return vectors

    def embed_query(self, query: str) -> list[float]:
        return self._embed_texts([query], "query")[0]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return self._embed_texts(texts, "document")


_configured_cache: dict[tuple[str, str, str], Embedder] = {}


def _configured_embedder() -> Embedder:
    cfg = config_mod.settings
    provider = getattr(cfg, "embed_provider", "gemini")
    if provider == "openai-compat":
        base_url = cfg.embed_base_url or cfg.chat_base_url
        api_key = cfg.embed_api_key or cfg.chat_api_key
        key = (provider, cfg.embed_model, base_url)
        emb = _configured_cache.get(key)
        if emb is None:
            emb = OpenAICompatEmbedder(
                model=cfg.embed_model, base_url=base_url, api_key=api_key
            )
            _configured_cache[key] = emb
        return emb
    if provider == "local":
        key = (provider, cfg.embed_model, "")
        emb = _configured_cache.get(key)
        if emb is None:
            emb = LocalEmbedder(model=cfg.embed_model)
            _configured_cache[key] = emb
        return emb
    return _embedder


def set_embedder(embedder: Embedder) -> None:
    """Swap the process-wide embedder (used by tests)."""
    global _custom_embedder
    _custom_embedder = embedder


def default_embedder() -> Embedder:
    if _custom_embedder is not None:
        return _custom_embedder
    return _configured_embedder()


def embed_query(query: str) -> list[float]:
    if _custom_embedder is not None:
        return _custom_embedder.embed_query(query)
    return _configured_embedder().embed_query(query)


def embed_documents(texts: list[str]) -> list[list[float]]:
    if _custom_embedder is not None:
        return _custom_embedder.embed_documents(texts)
    return _configured_embedder().embed_documents(texts)
