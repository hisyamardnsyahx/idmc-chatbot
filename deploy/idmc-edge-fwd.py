#!/usr/bin/env python3
"""Host-local TCP forwarder for the IDMC chatbot edge vhost.

Listens on the docker_netclub-public bridge gateway (default 172.19.0.1:18001)
and forwards to the loopback-only backend (127.0.0.1:8001). Lets netclub_nginx
reach the host systemd service without publishing host ports, adding compose
services, or binding the backend beyond loopback.

Only containers on the netclub-public bridge can reach the listen address;
the backend itself stays on 127.0.0.1. The exposed surface is the public
no-auth chat API, identical to what the public vhost serves to the internet,
so bridge clients gain no extra privilege. Costly endpoints are additionally
throttled by the edge `limit_req` zone.
"""

from __future__ import annotations

import asyncio
import logging
import os
import sys

LISTEN_HOST = os.environ.get("EDGE_FWD_LISTEN", "172.19.0.1")
LISTEN_PORT = int(os.environ.get("EDGE_FWD_PORT", "18001"))
TARGET_HOST = "127.0.0.1"
TARGET_PORT = 8001

log = logging.getLogger("idmc-edge-fwd")


async def _pipe(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    try:
        while True:
            data = await reader.read(65536)
            if not data:
                break
            writer.write(data)
            await writer.drain()
    except (ConnectionResetError, BrokenPipeError, asyncio.CancelledError):
        pass
    finally:
        try:
            writer.close()
        except Exception:  # noqa: BLE001 — close must not raise
            pass


async def _handle(
    client_reader: asyncio.StreamReader, client_writer: asyncio.StreamWriter
) -> None:
    try:
        upstream_reader, upstream_writer = await asyncio.open_connection(
            TARGET_HOST, TARGET_PORT
        )
    except OSError as exc:
        log.warning("backend unreachable: %s", exc)
        client_writer.close()
        return
    await asyncio.gather(
        _pipe(client_reader, upstream_writer),
        _pipe(upstream_reader, client_writer),
    )


async def _main() -> None:
    server = await asyncio.start_server(_handle, LISTEN_HOST, LISTEN_PORT)
    log.info("forwarding %s:%d -> %s:%d", LISTEN_HOST, LISTEN_PORT, TARGET_HOST, TARGET_PORT)
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    try:
        asyncio.run(_main())
    except KeyboardInterrupt:
        sys.exit(0)
