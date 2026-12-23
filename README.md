# MediaVault

MediaVault is a responsive media-link analyzer for public media that the visitor owns or is authorized to save.

## Frontend and hosted API

The frontend uses HTML5, CSS3 and vanilla JavaScript, bundled by Vite. It follows the MediaVault brand palette:

- Primary Blue: `#1B4D9E`
- Brand Red: `#CE2A2D`
- Grey: `#A8AAAC`
- Near Black: `#1A1A1A`
- White: `#FFFFFF`

The Vercel deployment includes a small serverless `POST /api/info` endpoint for public YouTube preview metadata. It uses YouTube's public oEmbed service and does not extract media stream URLs. The hosted endpoint clearly disables the download action until the separate worker is connected.

## MV shortcuts

The current Vercel domain supports path-based shortcuts:

```text
https://mediavault-five.vercel.app/mv/youtube/watch?v=VIDEO_ID
https://mediavault-five.vercel.app/mv/youtube/VIDEO_ID
https://mediavault-five.vercel.app/mv/facebook/watch?v=VIDEO_ID
https://mediavault-five.vercel.app/mv/instagram/reel/POST_ID
https://mediavault-five.vercel.app/mv/tiktok/@USER/video/VIDEO_ID
```

The first route is supported now for URL reconstruction and auto-analysis. Only the YouTube preview endpoint is currently connected on Vercel; the other platform routes prefill the original URL and require the worker for analysis.

Proposed branded domains such as `mvyoutube.com`, `mvyoutu.be`, `mvfacebook.com`, `mvfb.watch`, `mvinstagram.com` and `mvtiktok.com` are mapped in the frontend, but do not work on the public internet until each domain is registered, owned, added to Vercel and configured with DNS and HTTPS. Do not use an unowned domain.

## Worker

- `worker/`: FastAPI + yt-dlp + FFmpeg in Docker.
- `docker-compose.yml`: local worker runtime.

The Docker image includes FFmpeg, the current yt-dlp default extras, yt-dlp-ejs and Deno. The yt-dlp project documents EJS and a supported JavaScript runtime as required for full YouTube support; see its dependency guidance: https://github.com/yt-dlp/yt-dlp#dependencies.

### Run locally

Terminal 1:
```bash
npm install
npm run dev
```

Terminal 2:
```bash
docker compose up -d --build
```

### Complete production connection

1. Deploy the Docker worker to a Docker-capable host with HTTPS.
2. Set `FRONTEND_ORIGINS=https://mediavault-five.vercel.app`.
3. Set `VITE_API_BASE_URL` in the Vercel project to the worker's HTTPS origin.
4. Redeploy and test analysis and permitted downloads.

## Responsible use

Use MediaVault only for media you created, own, or are authorized to save. Respect copyright, privacy, creator download settings and each platform's terms. Do not bypass DRM, authentication, private-account restrictions or paywalls.

Advertisements remain disabled. Reserved ad areas do not load an advertising provider.

## License

MIT. See [LICENSE](./LICENSE).
