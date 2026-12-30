import asyncio

from fastapi import WebSocket
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.accounts import COOKIE, lookup, same_origin


async def session_socket(socket: WebSocket):
    """Notify open tabs when another client revokes this login."""
    if not same_origin(socket):
        await socket.close(4403)
        return

    token = socket.cookies.get(COOKIE)

    def active() -> bool:
        with Session(socket.app.state.db) as db:
            return lookup(db, token) is not None

    if not await run_in_threadpool(active):
        await socket.close(4401)
        return
    await socket.accept()
    await socket.send_json({"type": "session.active"})
    while True:
        try:
            message = await asyncio.wait_for(socket.receive(), timeout=3)
        except TimeoutError:
            if not await run_in_threadpool(active):
                await socket.close(4401)
                return
        else:
            if message["type"] != "websocket.disconnect":
                await socket.close(1008)
            return
