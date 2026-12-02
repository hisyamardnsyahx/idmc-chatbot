"""File-based chat sessions (no database needed)."""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from ..core.config import Settings, settings
from ..core.json_io import atomic_write_json, read_json

SESSION_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")


def normalize_owner(value: Any) -> str | None:
    """Return a valid owner id, or None when absent/invalid.

    The owner is a per-browser client id sent as ``X-Client-Id``. Invalid
    values are treated as absent so old clients keep working; they only ever
    see legacy ownerless sessions.
    """
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    if not cleaned or not SESSION_ID_RE.match(cleaned):
        return None
    return cleaned


def is_owner_match(session: dict[str, Any], owner: str | None) -> bool:
    """True when ``owner`` may access ``session``.

    Owned sessions require an exact match. Legacy ownerless sessions are
    accessible to anyone by exact id (ids are unguessable) but never listed
    to owned callers.
    """
    session_owner = session.get("owner")
    if isinstance(session_owner, str) and session_owner:
        return owner is not None and session_owner == owner
    return True


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _path(cfg: Settings, session_id: str) -> Path:
    if not isinstance(session_id, str) or not SESSION_ID_RE.match(session_id):
        raise ValueError(f"Invalid session id: {session_id!r}")
    target = (cfg.sessions_dir / f"{session_id}.json").resolve()
    base = cfg.sessions_dir.resolve()
    if not target.is_relative_to(base):
        raise ValueError(f"Session path escape attempt: {session_id!r}")
    return target


def create_session(
    title: str = "New chat",
    cfg: Settings | None = None,
    session_id: str | None = None,
    owner: str | None = None,
) -> dict[str, Any]:
    cfg = cfg or settings
    if not session_id or not isinstance(session_id, str) or not SESSION_ID_RE.match(session_id):
        session_id = uuid.uuid4().hex[:12]
    session = {
        "id": session_id,
        "title": title,
        "created_at": _now(),
        "updated_at": _now(),
        "turns": [],
    }
    clean_owner = normalize_owner(owner)
    if clean_owner:
        session["owner"] = clean_owner
    atomic_write_json(_path(cfg, session_id), session)
    return session


def get_session(session_id: str, cfg: Settings | None = None) -> dict[str, Any] | None:
    cfg = cfg or settings
    try:
        p = _path(cfg, session_id)
    except (ValueError, TypeError):
        return None
    data = read_json(p)
    return data if isinstance(data, dict) else None


def list_sessions(cfg: Settings | None = None, owner: str | None = None) -> list[dict[str, Any]]:
    cfg = cfg or settings
    cfg.sessions_dir.mkdir(parents=True, exist_ok=True)
    clean_owner = normalize_owner(owner)
    out = []
    for f in cfg.sessions_dir.glob("*.json"):
        data = read_json(f)
        if isinstance(data, dict):
            session_owner = data.get("owner")
            if isinstance(session_owner, str) and session_owner:
                # Owned sessions are only visible to their owner.
                if clean_owner is None or session_owner != clean_owner:
                    continue
            elif clean_owner is not None:
                # Legacy ownerless sessions are never listed to owned callers,
                # so one browser never sees another era's global history.
                continue
            out.append(
                {
                    "id": data.get("id", f.stem),
                    "title": data.get("title", "Chat"),
                    "updated_at": data.get("updated_at", ""),
                    "turn_count": len(data.get("turns") or []),
                }
            )
    out.sort(key=lambda s: s["updated_at"], reverse=True)
    return out


def append_turn(
    session_id: str,
    role: str,
    text: str,
    sources: list[dict[str, Any]] | None = None,
    cfg: Settings | None = None,
) -> dict[str, Any]:
    cfg = cfg or settings
    session = get_session(session_id, cfg)
    if session is None:
        raise ValueError(f"session {session_id} not found")
    session.setdefault("turns", []).append(
        {"role": role, "text": text, "sources": sources or [], "at": _now()}
    )
    if role == "user" and len(session["turns"]) == 1 and text.strip():
        session["title"] = text.strip()[:60]
    session["updated_at"] = _now()
    atomic_write_json(_path(cfg, session_id), session)
    return session


def claim_session(session_id: str, owner: str | None, cfg: Settings | None = None) -> dict[str, Any] | None:
    """Stamp a legacy ownerless session with ``owner`` (in-flight upgrade)."""
    cfg = cfg or settings
    clean_owner = normalize_owner(owner)
    if not clean_owner:
        return get_session(session_id, cfg)
    session = get_session(session_id, cfg)
    if session is None or session.get("owner"):
        return session
    session["owner"] = clean_owner
    session["updated_at"] = _now()
    atomic_write_json(_path(cfg, session_id), session)
    return session


def delete_session(session_id: str, cfg: Settings | None = None, owner: str | None = None) -> bool:
    cfg = cfg or settings
    try:
        p = _path(cfg, session_id)
    except (ValueError, TypeError):
        return False
    if not p.exists():
        return False
    clean_owner = normalize_owner(owner)
    if clean_owner is not None:
        session = get_session(session_id, cfg)
        if session is not None and not is_owner_match(session, clean_owner):
            return False
    elif isinstance((get_session(session_id, cfg) or {}).get("owner"), str):
        # Ownerless callers cannot delete someone else's owned session.
        return False
    try:
        p.unlink()
        return True
    except OSError:
        return False


def rename_session(
    session_id: str,
    new_title: str,
    cfg: Settings | None = None,
    owner: str | None = None,
) -> dict[str, Any] | None:
    cfg = cfg or settings
    session = get_session(session_id, cfg)
    if session is None:
        return None
    clean_owner = normalize_owner(owner)
    if clean_owner is not None:
        if not is_owner_match(session, clean_owner):
            return None
    elif isinstance(session.get("owner"), str) and session.get("owner"):
        return None
    cleaned = new_title.strip()[:100]
    session["title"] = cleaned if cleaned else "Percakapan"
    session["updated_at"] = _now()
    atomic_write_json(_path(cfg, session_id), session)
    return session


def clear_all_sessions(cfg: Settings | None = None, owner: str | None = None) -> int:
    cfg = cfg or settings
    cfg.sessions_dir.mkdir(parents=True, exist_ok=True)
    clean_owner = normalize_owner(owner)
    count = 0
    for f in cfg.sessions_dir.glob("*.json"):
        try:
            data = read_json(f)
            if isinstance(data, dict):
                session_owner = data.get("owner")
                if clean_owner is not None:
                    # Scoped wipe: only this browser's own sessions.
                    if session_owner != clean_owner:
                        continue
                elif isinstance(session_owner, str) and session_owner:
                    # Ownerless callers only clear legacy ownerless sessions.
                    continue
            f.unlink()
            count += 1
        except OSError:
            pass
    return count


def count_all_sessions(cfg: Settings | None = None) -> int:
    """Total session files regardless of owner (ops stats only)."""
    cfg = cfg or settings
    cfg.sessions_dir.mkdir(parents=True, exist_ok=True)
    return sum(1 for _ in cfg.sessions_dir.glob("*.json"))


def history_for_model(
    session: dict[str, Any], cfg: Settings | None = None, limit: int | None = None
) -> list[dict[str, str]]:
    cfg = cfg or settings
    limit = limit or cfg.history_turns
    turns = (session.get("turns") or [])[-limit * 2 :]
    return [{"role": t["role"], "text": t["text"]} for t in turns if t.get("text")]
