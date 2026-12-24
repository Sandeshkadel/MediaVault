from __future__ import annotations

import base64
import hashlib
import hmac
import ipaddress
import json
import os
import re
import time
from pathlib import PurePosixPath
from urllib.error import URLError
from urllib.parse import parse_qs, unquote, urlencode, urlparse
from urllib.request import Request as URLRequest, urlopen

import yt_dlp
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, Field

APP_NAME = "MediaVault Direct Resolver"
TICKET_SECRET = os.getenv("DOWNLOAD_TICKET_SECRET", "")
TICKET_TTL_SECONDS = 300
MAX_FORMATS = 80
COBALT_TIMEOUT_SECONDS = 24
ALLOWED_MEDIA_EXTENSIONS = {
    "aac", "flac", "m4a", "m4v", "mkv", "mov", "mp3", "mp4",
    "mpeg", "mpg", "oga", "ogg", "opus", "ts", "wav", "webm",
}
AUDIO_MEDIA_EXTENSIONS = {"aac", "flac", "m4a", "mp3", "oga", "ogg", "opus", "wav"}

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
    version="1.4.0",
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
        # curl-cffi enables Chrome-compatible TLS fingerprints for extractors
        # where browser impersonation is supported. This is compatibility, not
        # an authentication or anti-bot bypass.
        "impersonate": "chrome",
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


def safe_cobalt_download_url(raw_url: object, cobalt_base: str) -> str | None:
    """Accept only public HTTPS media URLs, never Cobalt's own proxy/tunnel."""
    if not isinstance(raw_url, str) or len(raw_url) > 8192:
        return None
    try:
        parsed = urlparse(raw_url.strip())
        port = parsed.port
    except (TypeError, ValueError):
        return None

    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        return None
    if port not in (None, 443):
        return None

    host = parsed.hostname.lower().rstrip(".")
    if host == "localhost" or host.endswith((".local", ".internal", ".localhost")):
        return None
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        address = None
    if address is not None and not address.is_global:
        return None

    # A Cobalt-hosted tunnel would proxy the media through our service. Keep
    # MediaVault's direct-to-browser contract by accepting external redirects only.
    try:
        cobalt_host = (urlparse(cobalt_base).hostname or "").lower().rstrip(".")
    except Exception:
        cobalt_host = ""
    if cobalt_host and host == cobalt_host:
        return None

    return parsed.geturl()


def _media_filename(raw_filename: object, fallback: str, default_ext: str = "mp4") -> tuple[str, str]:
    value = unquote(str(raw_filename or "")).replace("\\", "/")
    name = PurePosixPath(value.split("?", 1)[0]).name
    if not name:
        name = fallback

    stem, dot, raw_ext = name.rpartition(".")
    ext = raw_ext.lower() if dot else ""
    if ext not in ALLOWED_MEDIA_EXTENSIONS:
        ext = default_ext
        stem = name if not dot else (stem or fallback)
    title = re.sub(r"[\x00-\x1f]+", " ", stem or fallback).strip()
    title = re.sub(r"\s+", " ", title)[:240] or fallback
    return title, ext


def fetch_cobalt_direct_media(media_url: str) -> dict | None:
    """
    Use the private, self-hosted Cobalt service as a secondary extractor.

    Only Cobalt's external redirect URLs are accepted. Cobalt tunnel responses
    are deliberately rejected so media bytes are never proxied through a server.
    """
    cobalt_base = os.getenv("COBALT_API_URL", "").strip()
    if not cobalt_base:
        return None

    try:
        parsed_base = urlparse(cobalt_base)
        if parsed_base.scheme not in {"http", "https"} or not parsed_base.hostname:
            return None
        endpoint = cobalt_base.rstrip("/") + "/"
        request = URLRequest(
            endpoint,
            data=json.dumps({
                "url": media_url,
                "videoQuality": "max",
                "audioFormat": "best",
                "downloadMode": "auto",
                "localProcessing": "disabled",
                "youtubeVideoCodec": "h264",
                "alwaysProxy": False,
                "disableMetadata": False,
            }).encode("utf-8"),
            headers={
                "Accept": "application/json",
                "Content-Type": "application/json",
                "User-Agent": "MediaVault/1.4",
            },
            method="POST",
        )
        with urlopen(request, timeout=COBALT_TIMEOUT_SECONDS) as upstream:
            if getattr(upstream, "status", 200) != 200:
                return None
            result = json.loads(upstream.read(1024 * 1024).decode("utf-8"))
    except (URLError, TimeoutError, OSError, ValueError, json.JSONDecodeError):
        return None

    if not isinstance(result, dict):
        return None

    status = result.get("status")
    raw_formats: list[tuple[str, str, str]] = []

    if status == "redirect":
        direct_url = safe_cobalt_download_url(result.get("url"), cobalt_base)
        filename = str(result.get("filename") or "media.mp4")
        filename_ext = PurePosixPath(unquote(filename).split("?", 1)[0]).suffix.lower().lstrip(".")
        kind = "audio" if filename_ext in AUDIO_MEDIA_EXTENSIONS else "video"
        if direct_url:
            raw_formats.append((kind, direct_url, filename))
    elif status == "picker":
        # Cobalt picker responses expose a list of items, not rich filenames.
        # Keep video items and optional background audio; the current UI has no
        # photo gallery workflow and deliberately does not proxy tunnel results.
        for index, item in enumerate(result.get("picker") or [], start=1):
            if not isinstance(item, dict) or item.get("type") != "video":
                continue
            direct_url = safe_cobalt_download_url(item.get("url"), cobalt_base)
            if direct_url:
                raw_formats.append(("video", direct_url, f"video-{index}.mp4"))
        audio_url = safe_cobalt_download_url(result.get("audio"), cobalt_base)
        if audio_url:
            raw_formats.append(("audio", audio_url, str(result.get("audioFilename") or "audio.mp3")))

    # "tunnel" intentionally isn't accepted: it would stream through Cobalt
    # instead of sending the visitor directly to the source/CDN.
    if not raw_formats:
        return None

    fallback_id = youtube_video_id(media_url) or hashlib.sha256(media_url.encode("utf-8")).hexdigest()[:12]
    formats = []
    title = ""
    for index, (kind, direct_url, filename) in enumerate(raw_formats[:MAX_FORMATS]):
        default_ext = "mp3" if kind == "audio" else "mp4"
        fallback_name = f"audio-{index + 1}.{default_ext}" if kind == "audio" else f"video-{index + 1}.{default_ext}"
        item_title, ext = _media_filename(filename, fallback_name, default_ext)
        if not title:
            title = item_title
        formats.append({
            "format_id": f"cobalt-{index + 1}",
            "ext": ext,
            "height": None,
            "width": None,
            "filesize": None,
            "format_note": "Cobalt direct source",
            "has_video": kind != "audio",
            "has_audio": kind == "audio" or kind == "video",
            "kind": "audio" if kind == "audio" else "video",
            "download_url": direct_url,
        })

    return {
        "id": fallback_id,
        "title": title or "Media",
        "uploader": "Resolved by Cobalt",
        "duration": None,
        "thumbnail": None,
        "width": None,
        "height": None,
        "webpage_url": media_url,
        "formats": formats,
        "download_supported": bool(formats),
        "delivery_mode": "direct-to-browser",
        "media_stored_on_server": False,
        "analysis_mode": "cobalt-direct-redirect",
        "formats_note": (
            "Cobalt resolved this link. Your browser downloads directly from the external source URL; "
            "MediaVault and Cobalt do not proxy or store the media."
        ),
    }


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
            "with a bot-verification check. Public metadata loaded, but no downloadable format "
            "is available for this link right now. Open the original video on YouTube; MediaVault "
            "does not bypass sign-in or bot checks."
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


def media_response_headers() -> dict:
    return {
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex",
        "Referrer-Policy": "no-referrer",
    }


@app.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "service": APP_NAME,
        "version": "1.4.0",
        "delivery": "direct-to-browser",
        "media_storage": False,
        "secondary_resolver": "cobalt" if os.getenv("COBALT_API_URL") else "disabled",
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
        if exc.status_code in {422, 502}:
            cobalt_result = fetch_cobalt_direct_media(media_url)
            if cobalt_result:
                return JSONResponse(cobalt_result, headers=media_response_headers())

        if is_youtube_url(media_url) and exc.status_code == 422 and is_youtube_bot_check(str(exc.detail)):
            preview = fetch_youtube_oembed_preview(media_url)
            if preview:
                return JSONResponse(preview, headers=media_response_headers())
            raise HTTPException(
                status_code=422,
                detail=(
                    "YouTube refused media extraction from both MediaVault's primary resolver and "
                    "the Cobalt secondary resolver. Public preview metadata was also unavailable. "
                    "This is a source access restriction, not an invalid link. Open the video directly "
                    "on YouTube or try again later. MediaVault does not request account cookies or "
                    "proxy the video through its server."
                ),
            ) from exc
        raise

    formats = build_formats(info, media_url)
    if not formats:
        cobalt_result = fetch_cobalt_direct_media(media_url)
        if cobalt_result:
            return JSONResponse(cobalt_result, headers=media_response_headers())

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
            "The source did not expose a compatible direct single-file HTTPS format. "
            "The secondary resolver also did not return an external direct-download URL. "
            "MediaVault does not proxy, merge, or store media files."
        )

    return JSONResponse(response, headers=media_response_headers())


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

    return RedirectResponse(
        url=direct_url,
        status_code=302,
        headers=media_response_headers(),
    )
