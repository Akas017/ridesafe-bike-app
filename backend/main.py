import asyncio
import json
import re
import secrets
from datetime import datetime, timezone

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="RideSafe API")

# Local development only. Restrict this to your deployed
# frontend origin before production.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "https://ridesafe-bike-apps.vercel.app",
    ],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

# Prototype storage: all data is lost when the server restarts.
rides = {}
rooms_lock = asyncio.Lock()

MAX_RIDERS_PER_RIDE = 20


def new_ride_code():
    return secrets.token_hex(3).upper()


@app.get("/")
async def health():
    return {"status": "ok", "service": "RideSafe API"}


@app.post("/api/rides")
async def create_ride():
    async with rooms_lock:
        code = new_ride_code()
        while code in rides:
            code = new_ride_code()

        rides[code] = {
            "riders": {},
            "sockets": set(),
        }

    return {"ride_code": code}


@app.get("/api/rides/{code}")
async def get_ride(code: str):
    code = code.upper()
    room = rides.get(code)

    if room is None:
        return {"exists": False}

    return {
        "exists": True,
        "rider_count": len(room["riders"]),
        "riders": list(room["riders"].values()),
    }


@app.websocket("/ws/rides/{code}")
async def ride_socket(websocket: WebSocket, code: str):
    code = code.upper()

    if not re.fullmatch(r"[A-F0-9]{6}", code):
        await websocket.close(code=1008, reason="Invalid ride code")
        return

    async with rooms_lock:
        room = rides.get(code)

    if room is None:
        await websocket.close(code=1008, reason="Ride not found")
        return

    await websocket.accept()

    rider_id = secrets.token_urlsafe(12)
    async with rooms_lock:
        room["sockets"].add(websocket)

    try:
        await websocket.send_json({
            "type": "welcome",
            "rider_id": rider_id,
            "riders": list(room["riders"].values()),
        })

        async for raw in websocket.iter_text():
            if len(raw) > 4096:
                await websocket.close(
                    code=1009, reason="Message too large"
                )
                break

            try:
                message = json.loads(raw)
            except json.JSONDecodeError:
                continue

            if message.get("type") != "location":
                continue

            try:
                lat = float(message["lat"])
                lng = float(message["lng"])
                accuracy = float(message.get("accuracy", 0))
            except (KeyError, TypeError, ValueError):
                continue

            if not (
                -90 <= lat <= 90
                and -180 <= lng <= 180
                and 0 <= accuracy <= 100000
            ):
                continue

            rider = {
                "rider_id": rider_id,
                "lat": lat,
                "lng": lng,
                "accuracy": accuracy,
                "updated_at": datetime.now(
                    timezone.utc
                ).isoformat(),
            }

            async with rooms_lock:
                room["riders"][rider_id] = rider
                peers = list(room["sockets"])

            payload = {
                "type": "rider_location",
                **rider,
            }

            stale = []
            for peer in peers:
                if peer is websocket:
                    continue
                try:
                    await peer.send_json(payload)
                except Exception:
                    stale.append(peer)

            if stale:
                async with rooms_lock:
                    room["sockets"].difference_update(stale)

    except WebSocketDisconnect:
        pass
    finally:
        async with rooms_lock:
            room = rides.get(code)
            if room is not None:
                room["sockets"].discard(websocket)
                room["riders"].pop(rider_id, None)
                peers = list(room["sockets"])
            else:
                peers = []

        for peer in peers:
            try:
                await peer.send_json({
                    "type": "rider_left",
                    "rider_id": rider_id,
                })
            except Exception:
                pass
