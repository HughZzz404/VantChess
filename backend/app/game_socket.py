"""One API process. Signals carry no private data, sockets reload committed state."""

import asyncio
import logging
from contextlib import suppress
from dataclasses import dataclass, field
from uuid import UUID

from anyio import CancelScope
from fastapi import WebSocket, WebSocketDisconnect
from sqlalchemy import case, func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.accounts import COOKIE, same_origin
from app.adjudication import expire
from app.live import Denied, process
from app.models import Game
from app.presence import Connection, disconnect

HEARTBEAT_TIMEOUT = 12


@dataclass
class Channel:
    listeners: set[asyncio.Event] = field(default_factory=set)
    connected: set[Connection] = field(default_factory=set)


def notify(state, game_id: UUID, sender: asyncio.Event | None = None):
    channel = state.listeners.get(game_id)
    if not channel:
        return
    for signal in channel.listeners:
        if signal is not sender:
            signal.set()


def settle_due(state):
    # Settle even if both browsers closed or the process restarted.
    now = state.now()
    budget = case(
        (func.split_part(Game.current_fen, " ", 2) == "w", Game.white_ms), else_=Game.black_ms
    )
    due = (
        select(Game)
        .where(
            Game.source == "platform",
            Game.status == "playing",
            func.extract("epoch", now - Game.running_since) * 1000 >= budget,
        )
        .with_for_update(skip_locked=True)
    )
    with Session(state.db) as db, db.begin():
        return [game.id for game in db.scalars(due) if expire(game, now)]


async def timer(state, stop: asyncio.Event):
    failing = False
    while not stop.is_set():
        try:
            await asyncio.wait_for(stop.wait(), timeout=1)
            return
        except TimeoutError:
            pass
        try:
            for game_id in await run_in_threadpool(settle_due, state):
                notify(state, game_id)
            failing = False
        except SQLAlchemyError as exc:
            # DB may still be starting. Persisted baselines survive an outage.
            if not failing:
                logging.getLogger(__name__).warning(
                    "Clock settlement suspended (%s)", type(exc).__name__
                )
            failing = True


async def game_socket(socket: WebSocket, game_id: UUID):
    if not same_origin(socket):
        await socket.close(4403)
        return
    state = socket.app.state
    token = socket.cookies.get(COOKIE)
    signal = asyncio.Event()
    channel = state.listeners.setdefault(game_id, Channel())
    channel.listeners.add(signal)
    connection = Connection(channel.connected)
    loop = asyncio.get_running_loop()
    last_received = loop.time()
    last = -1
    last_offer = 0
    reader = None
    wake = None
    try:
        text = None
        while True:
            event, changed = await run_in_threadpool(
                process, state, game_id, token, text, last, last_offer, connection
            )
            if changed:
                notify(state, game_id, sender=signal)
            if last < 0:
                await socket.accept()
            if event:
                await socket.send_json(event)
                if connection.leaving:
                    await socket.close(1000)
                    break
                if "rematch" in event["data"]:
                    last_offer = event["data"]["rematch"]["revision"]
                if event["type"] not in ("error", "pong", "rematch.changed"):
                    last = event["version"]
                    if event["type"] == "move.accepted" and event["data"]["status"] == "finished":
                        await socket.send_json({**event, "type": "game.ended"})
                elif event["version"] != last:
                    signal.set()

            if not reader:
                reader = asyncio.create_task(socket.receive())
            if not wake:
                wake = asyncio.create_task(signal.wait())
            done, _ = await asyncio.wait(
                [reader, wake],
                timeout=min(3, max(0, last_received + HEARTBEAT_TIMEOUT - loop.time())),
                return_when=asyncio.FIRST_COMPLETED,
            )
            text = None
            if reader not in done and loop.time() - last_received >= HEARTBEAT_TIMEOUT:
                await socket.close(4000)
                break
            if wake in done and reader not in done:
                signal.clear()
                wake = None
            if reader in done:
                last_received = loop.time()
                message = reader.result()
                reader = None
                if message["type"] == "websocket.disconnect":
                    break
                text = message.get("text")
                if text is None or len(text) > 2048:
                    await socket.close(1008)
                    break
    except Denied as exc:
        await socket.close(exc.args[0])
    except SQLAlchemyError:
        await socket.close(1013)
    except WebSocketDisconnect:
        pass
    finally:
        with CancelScope(shield=True):
            channel.listeners.discard(signal)
            with suppress(SQLAlchemyError):
                if await run_in_threadpool(disconnect, state, game_id, connection):
                    notify(state, game_id)
            if not channel.listeners:
                state.listeners.pop(game_id, None)
            for task in [reader, wake]:
                if task:
                    task.cancel()
                    with suppress(asyncio.CancelledError, WebSocketDisconnect):
                        await task
