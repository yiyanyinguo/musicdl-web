"""In-memory, two-member synchronized listening room state machine.

Designed for the project's single Gunicorn worker. Room state is volatile and
is intentionally not persisted; use one worker when deploying this feature.
"""
from __future__ import annotations

import secrets
import string
import threading
import time
from typing import Any

_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_ALLOWED_TRACK_FIELDS = (
    "token", "song_name", "singers", "source", "source_id", "source_label",
    "album", "ext", "duration", "cover_url", "has_lyric", "lossless",
)


class RoomError(ValueError):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


class SyncRooms:
    def __init__(self, ttl_seconds: int = 12 * 60 * 60, now=None):
        self._lock = threading.RLock()
        self._rooms: dict[str, dict[str, Any]] = {}
        self._ttl = ttl_seconds
        self._now = now or time.time
        self._wall_ms = lambda: int(time.time() * 1000)

    def _purge(self):
        cutoff = self._now() - self._ttl
        for code in [c for c, r in self._rooms.items() if r["updated_at"] < cutoff]:
            del self._rooms[code]

    def _public(self, room: dict, member_id: str | None = None) -> dict:
        now_ms = self._wall_ms()
        now_s = self._now()
        return {
            "code": room["code"],
            "phase": room["phase"],
            "revision": room["revision"],
            "members": len(room["members"]),
            "member_status": [
                {"role": info["role"], "connected": bool(info.get("connected")) and now_s - info["last_seen"] <= 5}
                for info in room["members"].values()
            ],
            "member_profiles": [
                {"role": info["role"], "nickname": info.get("nickname", ""), "avatar": info.get("avatar", "")}
                for info in room["members"].values()
            ],
            "events": list(room.get("events", [])[-8:]),
            "you": member_id,
            "track": dict(room["track"]) if room["track"] else None,
            "ended": len(room["ended"]),
            "ready": len(room["ready"]),
            "start_at_ms": room["start_at_ms"],
            "position": room["position"],
            "queue": [dict(t) for t in room["queue"]],
            "queue_index": room["queue_index"],
            "server_now_ms": now_ms,
        }

    def _room(self, code: str) -> dict:
        room = self._rooms.get((code or "").strip().upper())
        if room is None:
            raise RoomError("听歌房不存在或已过期", 404)
        room["updated_at"] = self._now()
        return room

    def _member(self, room: dict, token: str) -> str:
        member = room["members"].get(token)
        if member is None:
            raise RoomError("房间成员凭证无效", 403)
        member["last_seen"] = self._now()
        member["connected"] = True
        return member["role"]

    @staticmethod
    def _record(room: dict, token: str, text: str):
        info = room["members"].get(token, {})
        room.setdefault("events", []).append({
            "role": info.get("role", "成员"),
            "text": text,
            "at": int(time.time() * 1000),
        })
        room["events"] = room["events"][-16:]

    @staticmethod
    def _clean_profile(profile: dict | None) -> dict:
        profile = profile if isinstance(profile, dict) else {}
        nickname = str(profile.get("nickname", "")).strip()[:24]
        avatar = str(profile.get("avatar", ""))
        if len(avatar) > 12_000 or (avatar and not avatar.startswith("data:image/")):
            avatar = ""
        return {"nickname": nickname, "avatar": avatar}

    def update_profile(self, code: str, token: str, profile: dict | None) -> dict:
        with self._lock:
            room = self._room(code)
            self._member(room, token)
            room["members"][token].update(self._clean_profile(profile))
            return self._public(room)

    def create(self, profile: dict | None = None) -> dict:
        with self._lock:
            self._purge()
            if len(self._rooms) >= 1000:
                raise RoomError("当前房间较多，请稍后再试", 503)
            while True:
                code = "".join(secrets.choice(_CODE_ALPHABET) for _ in range(8))
                if code not in self._rooms:
                    break
            token = secrets.token_urlsafe(24)
            now = self._now()
            clean_profile = self._clean_profile(profile)
            self._rooms[code] = {
                "code": code,
                "members": {token: {"role": "host", "last_seen": now, "connected": True, **clean_profile}},
                "phase": "waiting", "events": [],
                "revision": 0, "track": None, "queue": [], "queue_index": 0,
                "ended": set(), "ready": set(), "start_at_ms": None,
                "position": 0.0, "updated_at": now,
            }
            self._record(self._rooms[code], token, "创建了听歌房")
            return {"member_token": token, **self._public(self._rooms[code], "host")}

    def join(self, code: str, profile: dict | None = None) -> dict:
        with self._lock:
            self._purge()
            room = self._room(code)
            if len(room["members"]) >= 2:
                # A disconnected guest slot can be reclaimed by a new joiner.
                replaceable = next((t for t, info in room["members"].items()
                                    if not info.get("connected") and info.get("role") == "guest"), None)
                if replaceable is None:
                    raise RoomError("房间已经坐满", 409)
                del room["members"][replaceable]
            token = secrets.token_urlsafe(24)
            room["members"][token] = {"role": "guest", "last_seen": self._now(), "connected": True, **self._clean_profile(profile)}
            if room["phase"] == "waiting":
                room["phase"] = "waiting_track"
            self._record(room, token, "连接成功，加入了房间")
            return {"member_token": token, **self._public(room, "guest")}

    def state(self, code: str, token: str) -> dict:
        with self._lock:
            room = self._room(code)
            member = self._member(room, token)
            if room["phase"] == "starting" and room["start_at_ms"] <= self._wall_ms():
                room["phase"] = "playing"
                room["start_at_ms"] = None
            return self._public(room, member)

    def select_track(self, code: str, token: str, track: dict, manual: bool = False,
                     queue: list | None = None, queue_index: int = 0) -> dict:
        if not isinstance(track, dict) or not isinstance(track.get("token"), str) or not track["token"]:
            raise RoomError("曲目缺少有效 token")
        safe_track = {k: track[k] for k in _ALLOWED_TRACK_FIELDS if k in track}
        with self._lock:
            room = self._room(code)
            self._member(room, token)
            if len(room["members"]) != 2:
                raise RoomError("需要两位成员都加入房间后才能选歌", 409)
            if room["track"] and not manual:
                if room["phase"] != "waiting_track" or len(room["ended"]) != 2:
                    raise RoomError("需要等双方都听完当前歌曲后才能自动切歌", 409)
            safe_queue = []
            if isinstance(queue, list):
                safe_queue = [
                    {k: item[k] for k in _ALLOWED_TRACK_FIELDS if k in item}
                    for item in queue[:500]
                    if isinstance(item, dict) and isinstance(item.get("token"), str)
                ]
            if not safe_queue:
                safe_queue = [safe_track]
                queue_index = 0
            if not isinstance(queue_index, int) or not (0 <= queue_index < len(safe_queue)):
                queue_index = 0
            room["revision"] += 1
            room["track"] = safe_track
            room["queue"] = safe_queue
            room["queue_index"] = queue_index
            room["phase"] = "loading"
            room["ended"] = set()
            room["ready"] = set()
            room["start_at_ms"] = None
            room["position"] = 0.0
            title = safe_track.get("song_name") or "歌曲"
            self._record(room, token, f"切换到《{title}》" if manual else f"选择了《{title}》")
            return self._public(room, room["members"][token]["role"])

    def ready(self, code: str, token: str, revision: int, loaded: bool = True) -> dict:
        with self._lock:
            room = self._room(code)
            member = self._member(room, token)
            if room["track"] is None or revision != room["revision"]:
                raise RoomError("歌曲状态已变化，请重新读取房间", 409)
            if len(room["members"]) != 2:
                raise RoomError("等待另一位成员加入", 409)
            if loaded:
                was_ready = token in room["ready"]
                room["ready"].add(token)
                if not was_ready:
                    self._record(room, token, "歌曲加载完成")
            else:
                room["ready"].discard(token)
            if len(room["ready"]) == 2:
                room["phase"] = "starting"
                room["start_at_ms"] = self._wall_ms() + 1200
            else:
                room["phase"] = "loading"
                room["start_at_ms"] = None
            return self._public(room, member)

    def ended(self, code: str, token: str, revision: int) -> dict:
        with self._lock:
            room = self._room(code)
            member = self._member(room, token)
            if room["track"] is None or revision != room["revision"]:
                raise RoomError("歌曲状态已变化，请重新读取房间", 409)
            room["ended"].add(token)
            room["ready"].discard(token)
            self._record(room, token, "听完了，等待另一位")
            room["start_at_ms"] = None
            if len(room["ended"]) == 2:
                next_index = room["queue_index"] + 1
                if next_index < len(room["queue"]):
                    room["queue_index"] = next_index
                    room["track"] = dict(room["queue"][next_index])
                    room["revision"] += 1
                    room["ended"] = set()
                    room["ready"] = set()
                    room["position"] = 0.0
                    room["phase"] = "loading"
                else:
                    room["phase"] = "waiting_track"
                room["ended"] = set()
            else:
                room["phase"] = "waiting_end"
            return self._public(room, member)

    def pause(self, code: str, token: str, position: float) -> dict:
        with self._lock:
            room = self._room(code)
            member = self._member(room, token)
            if room["track"] is None:
                raise RoomError("房间里还没有歌曲", 409)
            try:
                room["position"] = max(0.0, float(position))
            except (TypeError, ValueError):
                room["position"] = 0.0
            room["phase"] = "paused"
            self._record(room, token, "暂停了播放")
            room["ready"] = set()
            room["start_at_ms"] = None
            return self._public(room, member)

    def resume_ready(self, code: str, token: str, revision: int, position: float = 0) -> dict:
        """Any member can resume the whole room with one click.

        A pause is a shared room state, so requiring a second independent resume
        click can leave one or both players stranded. Instead, the first valid
        resume request arms a shared future start point for both loaded players.
        """
        with self._lock:
            room = self._room(code)
            member = self._member(room, token)
            if room["phase"] != "paused" or revision != room["revision"]:
                raise RoomError("当前不能恢复播放", 409)
            room["ready"] = set(room["members"])
            self._record(room, token, "发起继续播放")
            room["phase"] = "starting"
            room["start_at_ms"] = self._wall_ms() + 1200
            return self._public(room, member)

    def leave(self, code: str, token: str) -> dict:
        with self._lock:
            room = self._room(code)
            member_role = self._member(room, token)
            self._record(room, token, "退出了听歌房")
            room["members"][token]["connected"] = False
            room["members"][token]["last_seen"] = self._now()
            if not room["members"]:
                del self._rooms[room["code"]]
                return {"closed": True}
            room["phase"] = "waiting"
            room["ready"].clear()
            room["ended"].clear()
            room["start_at_ms"] = None
            return {"closed": False, **self._public(room)}
