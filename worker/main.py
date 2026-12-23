from __future__ import annotations

import os
import re
import shutil
import tempfile
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

import yt_dlp
from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

APP_NAME = "MediaVault Worker"
MAX_FILE_BYTES = int(os.getenv("MAX_FILE_BYTES", str(1024 * 1024 * 1024)))
ALLOWED_DOMAINS = {
    "youtube.com", "youtu.be", "youtube-nocookie.com",
    "instagram.com", "tiktok.com", "facebook.com", "fb.watch",
    "x.com", "twitter.com", "reddit.com", "redd.it", "v.redd.it",
    "pinterest.com", "pinterest.co.uk", "vimeo.com", "twitch.tv",
    "dailymotion.com", "linkedin.com", "threads.net", "snapchat.com",
}

app = FastAPI(
    title=APP_NAME,
    version="1.0.0",
    description="Media extraction worker for public media the requester is authorized to download.",
)

origins = [item.strip() for item in os.getenv("FRONTEND_ORIGINS", "").split(",") if item.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"https://([a-z0-9-]+\.)?vercel\.app" if os.getenv("ALLOW_VERCEL_PREVIEWS", "false").lower() == "true" else None,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
    expose_headers=["Content-Disposition", "Content-Length"],
)

class LinkRequest(BaseModel):
    url: str = Field(min_length=10, max_length=2048)

class DownloadRequest(LinkRequest):
    quality: Literal["best", "1080p", "720p", "480p", "audio"] = "best"
    rights_acknowledged: bool = False


def validate_public_url(raw_url: str) -> str:
    parsed = urlparse(raw_url.strip())
    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(status_code=400, detail="Only complete HTTPS media links are accepted.")
    host = parsed.hostname.lower().rstrip(".")
    if host in {"localhost", "127.0.0.1", "::1"} or host.endswith(".local"):
        raise HTTPException(status_code=400, detail="This host is not supported.")
    if not any(host == domain or host.endswith("." + domain) for domain in ALLOWED_DOMAINS):
        raise HTTPException(status_code=400, detail="This platform is not in the supported public-media list.")
    return raw_url.strip()


def base_options() -> dict:
    return {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "skip_download": True,
        "ignoreerrors": False,
        "socket_timeout": 15,
        "retries": 2,
        "extractor_retries": 1,
        "cachedir": False,
        "nocheckcertificate": False,
    }


def cleanup_directory(directory: str) -> None:
    shutil.rmtree(directory, ignore_errors=True)


def safe_filename(value: str) -> str:
    value = re.sub(r"[\\/:*?\"<>|\x00-\x1f]", "_", value).strip(" ._")
    return value[:120] or "mediavault-download"


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": APP_NAME, "version": "1.1.0"}


@app.post("/api/info")
def get_media_info(payload: LinkRequest) -> dict:
    media_url = validate_public_url(payload.url)
    try:
        with yt_dlp.YoutubeDL(base_options()) as downloader:
            info = downloader.extract_info(media_url, download=False)
    except yt_dlp.utils.DownloadError as exc:
        message = str(exc).split(";", 1)[0]
        raise HTTPException(status_code=422, detail=f"The source could not provide this media: {message[:240]}") from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail="The source could not be reached. Check the link and try again.") from exc

    if not info:
        raise HTTPException(status_code=422, detail="No downloadable media was found at this link.")

    formats = []
    seen = set()
    for item in info.get("formats") or []:
        height = item.get("height")
        ext = item.get("ext")
        if not ext or (height is None and item.get("vcodec") == "none"):
            continue
        key = (height, ext, item.get("acodec") != "none")
        if key in seen:
            continue
        seen.add(key)
        formats.append({
            "format_id": str(item.get("format_id", "")),
            "ext": ext,
            "height": height,
            "filesize": item.get("filesize") or item.get("filesize_approx"),
        })
    formats.sort(key=lambda item: (item["height"] or 0, item["ext"]), reverse=True)

    return {
        "id": str(info.get("id", "")),
        "title": str(info.get("title") or "Untitled media")[:240],
        "uploader": str(info.get("uploader") or info.get("channel") or "")[:120],
        "duration": info.get("duration"),
        "thumbnail": info.get("thumbnail"),
        "width": info.get("width"),
        "height": info.get("height"),
        "webpage_url": info.get("webpage_url") or media_url,
        "formats": formats[:30],
    }


@app.post("/api/download")
def download_media(payload: DownloadRequest, background_tasks: BackgroundTasks) -> FileResponse:
    if not payload.rights_acknowledged:
        raise HTTPException(status_code=400, detail="Confirm that you have the right to download this media before continuing.")
    media_url = validate_public_url(payload.url)
    selectors = {
        "best": "bestvideo*+bestaudio/best",
        "1080p": "bestvideo[height<=1080]+bestaudio/best[height<=1080]/best",
        "720p": "bestvideo[height<=720]+bestaudio/best[height<=720]/best",
        "480p": "bestvideo[height<=480]+bestaudio/best[height<=480]/best",
        "audio": "bestaudio/best",
    }
    work_dir = tempfile.mkdtemp(prefix="mediavault-")
    output_template = str(Path(work_dir) / "%(title).100B.%(ext)s")
    postprocessors = (
        [{"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": "192"}]
        if payload.quality == "audio"
        else [{"key": "FFmpegVideoRemuxer", "preferedformat": "mp4"}]
    )
    options = {
        **base_options(),
        "skip_download": False,
        "format": selectors[payload.quality],
        "outtmpl": output_template,
        "max_filesize": MAX_FILE_BYTES,
        "overwrites": True,
        "continuedl": False,
        "restrictfilenames": True,
        "merge_output_format": "mp4",
        "postprocessors": postprocessors,
    }

    try:
        with yt_dlp.YoutubeDL(options) as downloader:
            result = downloader.extract_info(media_url, download=True)
            prepared = Path(downloader.prepare_filename(result))
            if payload.quality == "audio":
                audio_candidates = list(Path(work_dir).glob("*.mp3"))
                if audio_candidates:
                    prepared = audio_candidates[0]
            elif not prepared.exists():
                mp4_candidates = list(Path(work_dir).glob("*.mp4"))
                if mp4_candidates:
                    prepared = mp4_candidates[0]
            if not prepared.exists():
                candidates = [path for path in Path(work_dir).iterdir() if path.is_file() and not path.name.endswith(".part")]
                if not candidates:
                    raise HTTPException(status_code=422, detail="The source did not produce a downloadable file.")
                prepared = candidates[0]
            if prepared.stat().st_size > MAX_FILE_BYTES:
                raise HTTPException(status_code=413, detail="This file is larger than the current download limit.")
    except HTTPException:
        cleanup_directory(work_dir)
        raise
    except yt_dlp.utils.DownloadError as exc:
        cleanup_directory(work_dir)
        message = str(exc).split(";", 1)[0]
        if "maximum file size" in message.lower():
            raise HTTPException(status_code=413, detail="This file is larger than the current download limit.") from exc
        raise HTTPException(status_code=422, detail=f"The source could not be downloaded: {message[:240]}") from exc
    except Exception as exc:
        cleanup_directory(work_dir)
        raise HTTPException(status_code=502, detail="The download could not be prepared. Please try another quality or link.") from exc

    if not prepared.exists():
        cleanup_directory(work_dir)
        raise HTTPException(status_code=500, detail="The completed file could not be located.")

    extension = prepared.suffix.lower()
    media_title = safe_filename(str(result.get("title") or "mediavault-download"))
    filename = f"{media_title}{extension}"
    media_type = "audio/mpeg" if extension == ".mp3" else "video/mp4" if extension == ".mp4" else "application/octet-stream"
    background_tasks.add_task(cleanup_directory, work_dir)
    return FileResponse(
        path=str(prepared),
        filename=filename,
        media_type=media_type,
        background=background_tasks,
    )
