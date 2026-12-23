from __future__ import annotations

import base64
import hashlib
import hmac
import ipaddress
import json
import os
import re
import time
from urllib.error import URLError
from urllib.parse import parse_qs, urlencode, urlparse
from urllib.request import Request as URLRequest, urlopen

import yt_dlp
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, Field

APP_NAME = "MediaVault Direct Resolver"
TICKET_SECRET = os.getenv("DOWNLOAD_TICKET_SECRET", "")
TICKET_TTL_SECONDS = 300
MAX_FORMATS = 80

ALLOWED_DOMAINS = {
    "youtube.com", "youtu.be", "youtube-nocookie.com",
    "instagram.com", "facebook.com", "fb.watch",
    "tiktok.com", "vm.tiktok.com",
    "x.com", "twitter.com", "t.co",
    "reddit.com", "redd.it", "v.redd.it",
    "vimeo.com", "twitch.tv", "dailymotion.com",
    "pinterest.com", "pinterest.co.uk", "threads.net", "snapchat.com",
    "linkedin.com", "soundcloud.com", "mixcloud.com", "tumblr.com",
    "streamable.com", "rumble.com", "bilibili.com", "b23.tv",
    "vk.com", "ok.ru", "rutube.ru", "likee.video", "loom.com",
    "kick.com", "odysee.com", "odysee.tv", "bandcamp.com", "archive.org",
}

app = FastAPI(
    title=APP_NAME,
    version="1.3.0",
    description=(
        "Metadata-only media resolver. The visitor's browser downloads directly "
        "from the source platform; MediaVault does not download or store media bytes."
    ),
)


class LinkRequest(BaseModel):
    url: str = Field(min_length=10, max_length=2048)


def validate_public_url(raw_url: str) -> str:
    try:
        parsed = urlparse(raw_url.strip())
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Enter a valid media URL.") from exc

    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(status_code=400, detail="Only complete HTTPS media links are accepted.")
    if parsed.username or parsed.password or parsed.port not in (None, 443):
        raise HTTPException(status_code=400, detail="Credentials and custom ports are not accepted in media links.")

    host = parsed.hostname.lower().rstrip(".")
    try:
        ipaddress.ip_address(host)
        raise HTTPException(status_code=400, detail="IP-address media links are not supported.")
    except ValueError:
        pass

    if host == "localhost" or host.endswith((".local", ".internal", ".localhost")):
        raise HTTPException(status_code=400, detail="This host is not supported.")

    if not any(host == domain or host.endswith("." + domain) for domain in ALLOWED_DOMAINS):
        raise HTTPException(
            status_code=400,
            detail="This platform is not in MediaVault's supported public-platform list.",
        )

    return parsed.geturl()


def extractor_options() -> dict:
    return {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "skip_download": True,
        "ignoreerrors": False,
        "socket_timeout": 18,
        "retries": 2,
        "extractor_retries": 2,
        "cachedir": False,
        "nocheckcertificate": False,
    }


def extract_info(media_url: str) -> dict:
    try:
        with yt_dlp.YoutubeDL(extractor_options()) as downloader:
            info = downloader.extract_info(media_url, download=False)
    except yt_dlp.utils.DownloadError as exc:
        message = str(exc).split(";", 1)[0]
        raise HTTPException(
            status_code=422,
            detail=f"The source could not provide public media information: {message[:220]}",
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail="The source could not be reached. Please check the link and try again.",
        ) from exc

    if not info:
        raise HTTPException(status_code=422, detail="No public media was found at this link.")
    return info


def is_youtube_url(media_url: str) -> bool:
    try:
        host = (urlparse(media_url).hostname or "").lower().rstrip(".")
    except Exception:
        return False
    return host in {"youtube.com", "youtu.be", "youtube-nocookie.com"} or host.endswith((".youtube.com", ".youtube-nocookie.com"))


def youtube_video_id(media_url: str) -> str | None:
    """Return a validated public YouTube video ID without following redirects."""
    try:
        parsed = urlparse(media_url)
    except Exception:
        return None

    host = (parsed.hostname or "").lower().rstrip(".")
    parts = [part for part in parsed.path.split("/") if part]
    candidate = None

    if host == "youtu.be":
        candidate = parts[0] if parts else None
    elif host == "youtube.com" or host.endswith((".youtube.com", ".youtube-nocookie.com")):
        if parsed.path.rstrip("/") == "/watch":
            candidate = parse_qs(parsed.query).get("v", [None])[0]
        elif len(parts) >= 2 and parts[0] in {"shorts", "embed", "live", "v"}:
            candidate = parts[1]

    if not isinstance(candidate, str) or not re.fullmatch(r"[A-Za-z0-9_-]{6,20}", candidate):
        return None
    return candidate


def is_youtube_bot_check(error_detail: str) -> bool:
    """Recognize YouTube's bot-check message across ASCII and Unicode punctuation."""
    message = str(error_detail or "").casefold()
    # YouTube/yt-dlp may return typographic apostrophes (U+2019/U+2018),
    # while the marker checks use ASCII. Normalize equivalent quote characters.
    message = message.translate(str.maketrans({
        "\u2018": "'",
        "\u2019": "'",
        "\u02bc": "'",
        "\uff07": "'",
    }))
    message = re.sub(r"\s+", " ", message).strip()
    return any(marker in message for marker in (
        "sign in to confirm you're not a bot",
        "sign in to confirm you are not a bot",
        "confirm you're not a bot",
        "confirm you are not a bot",
        "login_required",
    ))


def fetch_youtube_oembed_preview(media_url: str) -> dict | None:
    """
    Fetch only YouTube's public oEmbed metadata as a graceful fallback.
    It does not use account cookies, player tokens, proxies or media streams.
    """
    video_id = youtube_video_id(media_url)
    if not video_id:
        return None

    canonical_url = f"https://www.youtube.com/watch?v={video_id}"
    endpoint = "https://www.youtube.com/oembed?" + urlencode({
        "url": canonical_url,
        "format": "json",
    })
    request = URLRequest(
        endpoint,
        headers={
            "Accept": "application/json",
            "User-Agent": "MediaVault/1.4 (+https://mediavault-five.vercel.app)",
        },
        method="GET",
    )

    try:
        with urlopen(request, timeout=7) as upstream:
            if getattr(upstream, "status", 200) != 200:
                return None
            metadata = json.loads(upstream.read(1024 * 1024).decode("utf-8"))
    except (URLError, TimeoutError, OSError, ValueError, json.JSONDecodeError):
        return None

    title = metadata.get("title")
    if not isinstance(title, str) or not title.strip():
        return None

    thumbnail = metadata.get("thumbnail_url")
    if isinstance(thumbnail, str):
        try:
            thumbnail_host = (urlparse(thumbnail).hostname or "").lower()
        except Exception:
            thumbnail_host = ""
        if urlparse(thumbnail).scheme != "https" or thumbnail_host not in {"i.ytimg.com", "img.youtube.com"}:
            thumbnail = None
    else:
        thumbnail = None

    uploader = metadata.get("author_name")
    return {
        "id": video_id,
        "title": title.strip()[:240],
        "uploader": str(uploader or "YouTube creator")[:120],
        "duration": None,
        "thumbnail": thumbnail,
        "width": None,
        "height": None,
        "webpage_url": canonical_url,
        "formats": [],
        "download_supported": False,
        "delivery_mode": "direct-to-browser",
        "media_stored_on_server": False,
        "analysis_mode": "youtube-public-oembed-preview",
        "download_message": (
            "YouTube is refusing public video-format extraction from MediaVault's cloud server "
            "with a bot-verification check. The public title and thumbnail were loaded, but no "
            "downloadable format is available for this link right now. Open the original video "
            "on YouTube; MediaVault does not bypass sign-in or bot checks."
        ),
    }


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def decode_b64url(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def create_download_ticket(media_url: str, format_id: str) -> str:
    if not TICKET_SECRET:
        raise HTTPException(status_code=503, detail="Direct downloads are not configured.")

    payload = {
        "url": media_url,
        "format_id": str(format_id),
        "exp": int(time.time()) + TICKET_TTL_SECONDS,
    }
    raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    encoded = b64url(raw)
    signature = hmac.new(TICKET_SECRET.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256).digest()
    return encoded + "." + b64url(signature)


def read_download_ticket(ticket: str) -> dict:
    if not TICKET_SECRET:
        raise HTTPException(status_code=503, detail="Direct downloads are not configured.")

    try:
        encoded, supplied_signature = ticket.split(".", 1)
        expected = hmac.new(
            TICKET_SECRET.encode("utf-8"),
            encoded.encode("ascii"),
            hashlib.sha256,
        ).digest()
        actual = decode_b64url(supplied_signature)
        if not hmac.compare_digest(expected, actual):
            raise ValueError("Invalid signature.")
        payload = json.loads(decode_b64url(encoded).decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=400, detail="This download link is invalid. Analyze the media again.") from exc

    if not isinstance(payload, dict) or int(payload.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=410, detail="This download link expired. Analyze the media again.")
    if not payload.get("url") or not payload.get("format_id"):
        raise HTTPException(status_code=400, detail="This download link is incomplete.")

    payload["url"] = validate_public_url(payload["url"])
    return payload


def safe_format_url(format_item: dict) -> str | None:
    raw_url = format_item.get("url")
    if not isinstance(raw_url, str):
        return None

    try:
        parsed = urlparse(raw_url)
    except Exception:
        return None

    if parsed.scheme != "https" or not parsed.hostname:
        return None

    protocol = str(format_item.get("protocol") or "").lower()
    if any(marker in protocol for marker in ("m3u8", "dash", "f4m", "ism", "mms")):
        return None

    return raw_url


def format_size(format_item: dict) -> int | None:
    value = format_item.get("filesize") or format_item.get("filesize_approx")
    try:
        parsed = int(value)
        return parsed if parsed > 0 else None
    except (TypeError, ValueError):
        return None


def build_formats(info: dict, media_url: str) -> list[dict]:
    result: list[dict] = []
    seen: set[tuple] = set()

    for item in info.get("formats") or []:
        if not safe_format_url(item):
            continue

        format_id = item.get("format_id")
        ext = str(item.get("ext") or "").lower()
        if format_id is None or not ext:
            continue

        vcodec = str(item.get("vcodec") or "none").lower()
        acodec = str(item.get("acodec") or "none").lower()
        has_video = vcodec != "none"
        has_audio = acodec != "none"
        if not has_video and not has_audio:
            continue

        kind = "video" if has_video else "audio"
        key = (str(format_id), ext, kind)
        if key in seen:
            continue
        seen.add(key)

        height = item.get("height")
        size = format_size(item)
        note = str(item.get("format_note") or item.get("resolution") or "")
        if has_video and height:
            note = f"{height}p"
        elif kind == "audio" and item.get("abr"):
            note = f"{int(float(item['abr']))} kbps"

        ticket = create_download_ticket(media_url, str(format_id))
        result.append({
            "format_id": str(format_id),
            "ext": ext,
            "height": height,
            "width": item.get("width"),
            "filesize": size,
            "format_note": note,
            "has_video": has_video,
            "has_audio": has_audio,
            "kind": kind,
            "download_url": f"/api/download?ticket={ticket}",
        })

    result.sort(
        key=lambda item: (
            1 if item["kind"] == "video" and item["has_audio"] else 0,
            int(item.get("height") or 0),
            int(item.get("filesize") or 0),
        ),
        reverse=True,
    )
    return result[:MAX_FORMATS]


@app.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "service": APP_NAME,
        "version": "1.3.0",
        "delivery": "direct-to-browser",
        "media_storage": False,
    }


@app.get("/api/health")
def api_health() -> dict:
    return health()


@app.post("/api/info")
def get_media_info(payload: LinkRequest):
    media_url = validate_public_url(payload.url)

    try:
        info = extract_info(media_url)
    except HTTPException as exc:
        if is_youtube_url(media_url) and exc.status_code == 422 and is_youtube_bot_check(str(exc.detail)):
            preview = fetch_youtube_oembed_preview(media_url)
            if preview:
                return JSONResponse(
                    preview,
                    headers={
                        "Cache-Control": "no-store",
                        "X-Robots-Tag": "noindex",
                        "Referrer-Policy": "no-referrer",
                    },
                )
            raise HTTPException(
                status_code=422,
                detail=(
                    "YouTube refused both media-format extraction and its public preview metadata "
                    "from MediaVault's server. This is a YouTube access restriction, not an invalid "
                    "link. Open the video directly on YouTube or try again later. MediaVault does "
                    "not request your account cookies or bypass the verification."
                ),
            ) from exc
        raise

    formats = build_formats(info, media_url)

    response = {
        "id": str(info.get("id") or ""),
        "title": str(info.get("title") or "Untitled media")[:240],
        "uploader": str(info.get("uploader") or info.get("channel") or "")[:120],
        "duration": info.get("duration"),
        "thumbnail": info.get("thumbnail"),
        "width": info.get("width"),
        "height": info.get("height"),
        "webpage_url": info.get("webpage_url") or media_url,
        "formats": formats,
        "download_supported": bool(formats),
        "delivery_mode": "direct-to-browser",
        "media_stored_on_server": False,
        "formats_note": (
            "Downloads are delivered directly from the original source to the visitor's browser. "
            "MediaVault does not receive or store the media file."
        ),
    }

    if not formats:
        response["download_message"] = (
            "The source did not expose a direct, single-file HTTPS format. "
            "MediaVault does not proxy, merge, or store media files."
        )

    return JSONResponse(
        response,
        headers={
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex",
            "Referrer-Policy": "no-referrer",
        },
    )


@app.get("/api/download")
def start_direct_download(ticket: str = Query(min_length=20, max_length=6000)):
    payload = read_download_ticket(ticket)
    info = extract_info(payload["url"])

    selected = next(
        (
            item for item in (info.get("formats") or [])
            if str(item.get("format_id")) == str(payload["format_id"])
        ),
        None,
    )
    if not selected:
        raise HTTPException(
            status_code=410,
            detail="The selected source format expired or is no longer available. Analyze the link again.",
        )

    direct_url = safe_format_url(selected)
    if not direct_url:
        raise HTTPException(
            status_code=422,
            detail="This source format is not available as a direct single-file download.",
        )

    # Redirect only. The browser then downloads from the source CDN directly.
    return RedirectResponse(
        url=direct_url,
        status_code=302,
        headers={
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
            "X-Robots-Tag": "noindex",
        },
    )
