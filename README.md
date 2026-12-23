# MediaVault

**Your media. Your format.** MediaVault is a responsive web interface and self-hostable worker for saving publicly accessible media that the requester owns or is authorized to download.

> Use MediaVault only for content you own, created, or have permission to save. Respect copyright, privacy, and each source platform's terms. It is not intended to bypass DRM, private-account controls, paywalls, authentication, or other access restrictions.

## Stack
- React + TypeScript + Vite frontend
- FastAPI + yt-dlp extraction worker
- Docker Compose for local worker hosting
- Vercel for the frontend

## Run locally
```bash
npm install
npm run dev
```
Start the extraction worker in another terminal:
```bash
docker compose up -d --build
```
The worker listens on `http://localhost:8000`; the Vite dev server proxies `/api` to it.

## Deploy
Import `Sandeshkadel/MediaVault` into Vercel using the repository root. Then deploy the `worker/` Docker service to a Docker-capable host and set `VITE_API_BASE_URL` in Vercel to the worker's HTTPS URL before redeploying. The website can be deployed independently, but downloads remain disabled until the worker is online.

## API
- `GET /health`
- `POST /api/info`
- `POST /api/download` (requires `rights_acknowledged: true`)

The worker only accepts HTTPS links from its supported public-media domain allowlist and does not accept account cookies or passwords. Download size is limited to 1 GB by default. Site support depends on the source and the installed yt-dlp extractors.

## Responsible use
Only save media you own or have permission to download. Respect copyright, privacy and platform terms. Do not attempt to access private content or bypass DRM, authentication or paywalls. Keep the worker behind HTTPS and a reverse proxy with request throttling before public use.

## License
MIT (see `LICENSE`).
