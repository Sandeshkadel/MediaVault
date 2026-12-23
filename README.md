# MediaVault

MediaVault is a clean, responsive media-link analyzer for publicly accessible content that a visitor owns or is authorized to save.

## Product interface

The frontend is built with **HTML5, CSS3 and vanilla JavaScript**, bundled by Vite. It follows the MediaVault brand palette defined in the product requirements:

- Primary Blue: `#1B4D9E`
- Brand Red: `#CE2A2D`
- Grey: `#A8AAAC`
- Near Black: `#1A1A1A`
- White: `#FFFFFF`

It includes platform context navigation, URL paste/clear controls, automatic analysis when opened with `?url=<encoded-url>&autostart=analyze`, a genuine metadata result card, available quality choices, format selection, estimated source size when supplied, rights acknowledgement, and browser-side transfer progress based on received bytes.

## Current architecture

- `frontend/`: static HTML, CSS, vanilla JavaScript and local SVG brand asset.
- `worker/`: FastAPI + yt-dlp worker with FFmpeg in Docker.
- `docker-compose.yml`: local worker deployment.
- `gateway/`: reserved for the separate MV shortcut gateway.
- Vercel serves the frontend. The worker must be deployed separately to a Docker-capable host.

## Run locally

Terminal 1:
```bash
npm install
npm run dev
```

Terminal 2:
```bash
docker compose up -d --build
```

The Vite development server proxies `/api` to `http://127.0.0.1:8000`.

## Deploy

1. Deploy the worker from `worker/` to a Docker-capable host with HTTPS.
2. Configure the worker's `FRONTEND_ORIGINS` to the public MediaVault site origin.
3. Set `VITE_API_BASE_URL` in Vercel to the worker's HTTPS origin and redeploy the frontend.
4. Verify `GET /health`, metadata analysis, authorized downloads, CORS and file delivery.

## MV domain shortcuts

The product requirements propose domains such as `mvyoutube.com` and `mvinstagram.com`, but those domains are not confirmed as registered or owned. They are **not enabled** in this repository. Do not advertise them as active or route user traffic through them until ownership, trademark compatibility, DNS, HTTPS certificates and the gateway have been verified.

The required shortcut gateway is a separate hosted component and should use an explicit allowlist of owned hostnames, preserve path/query values via safe URL parsing, validate the destination mapping and redirect only to the configured MediaVault origin. Never implement an arbitrary open redirect.

## Download availability and responsible use

The frontend only presents source-derived metadata and quality presets supported by the current worker. The current worker provides MP4 video output and MP3 audio extraction with best available, 1080p, 720p and 480p video presets where the source supports them. It does not currently provide a Windows desktop client, SQLite download history, a native folder picker, full task cancellation, persistent SSE task progress, or a deployed shortcut gateway.

Use this service only for media you created, own, or are authorized to save, including public-domain or appropriately licensed media. Respect copyright, privacy, creator download settings and each platform's terms. Do not bypass DRM, authentication, private-account restrictions or paywalls.

Advertisements are disabled. The labelled ad areas are reserved layout space only; no ad provider or tracking script is loaded.

## API

- `GET /health`
- `POST /api/info`
- `POST /api/download` (requires `rights_acknowledged: true`)

## License

MIT. See [LICENSE](./LICENSE).
