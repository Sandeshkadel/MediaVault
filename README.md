# MediaVault

MediaVault is a responsive media link analyzer and direct-to-device downloader for public media that the visitor owns or is authorized to save.

## Direct-to-device delivery

**MediaVault does not download or store video/audio bytes.**

1. The primary backend inspects the submitted public link using yt-dlp in metadata-only mode (`skip_download`).
2. If yt-dlp fails or exposes no supported direct format, the backend asks a private, self-hosted [Cobalt API](https://github.com/imputnet/cobalt) to resolve the public link.
3. MediaVault accepts only Cobalt `redirect` results and external HTTPS media URLs from multi-item pickers. It deliberately rejects Cobalt `tunnel` and `local-processing` results, because those would proxy or process media through a server.
4. The backend returns available formats and short-lived signed tickets for yt-dlp formats, or an external direct URL for Cobalt formats.
5. The visitor's browser downloads directly from the source CDN. MediaVault does not receive or save the media response body.

Where the browser supports the File System Access API and the source allows CORS, MediaVault can stream the source response directly into a file selected by the visitor. Otherwise, it opens the source's direct download URL in the browser. The final filename/save behavior is controlled by the source and browser; some sources may play media in a tab instead of forcing a download.

Only direct HTTPS single-file formats are offered. Separate video-only and audio-only tracks are not merged on a server. Cobalt's tunneled and local-processing modes are not exposed by MediaVault. Media formats are limited to those the source actually exposes; source-side blocks and platform changes can still prevent extraction.

## Product interface

The frontend uses HTML5, CSS3, vanilla JavaScript, Vite and sql.js. Brand colors:

- Primary Blue: `#1B4D9E`
- Brand Red: `#CE2A2D`
- Grey: `#A8AAAC`
- Near Black: `#1A1A1A`
- White: `#FFFFFF`

It includes metadata preview, available single-file video/audio options, estimated source size, direct download flow, transfer status where browser CORS permits, mobile layouts, and a local SQLite activity history.

## Architecture and Vercel deployment

- `frontend/`: static HTML, CSS, JavaScript, local assets and browser-side SQLite.
- `worker/`: FastAPI metadata-only resolver, yt-dlp, Deno, curl-cffi and the Cobalt integration.
- `cobalt/`: upstream Cobalt API container image, kept private to this deployment.
- `vercel.json`: Vercel Services config; static frontend, backend and private Cobalt service deploy together. The backend calls Cobalt through a Vercel service binding; Cobalt has no public rewrite.
- `frontend/js/history.js`: SQLite compiled to WebAssembly and persisted in the visitor's IndexedDB. History metadata is local to that browser; no file bytes are stored in history.

The backend and Cobalt containers listen on port 9000. The Vercel project variable `PORT=9000` is configured for production, preview and development so Vercel routes requests to both containers. The backend also requires the encrypted `DOWNLOAD_TICKET_SECRET` variable. Vercel builds the backend from `worker/Dockerfile` and Cobalt from `cobalt/Dockerfile`. Cobalt is reachable only through the backend's private service binding.

## MV shortcuts

Path-based shortcuts work on the existing Vercel domain:

```text
https://mediavault-five.vercel.app/mv/youtube/VIDEO_ID
https://mediavault-five.vercel.app/mv/instagram/reel/POST_ID
https://mediavault-five.vercel.app/mv/facebook/watch/POST_ID
https://mediavault-five.vercel.app/mv/tiktok/@USER/video/VIDEO_ID
```

After the matching domains are registered, added to this Vercel project and configured with DNS and HTTPS, these same paths can be used on hostnames such as `mvyoutube.com/VIDEO_ID`, `mvinstagram.com/reel/POST_ID`, `mvfacebook.com/watch/POST_ID` and `mvtiktok.com/@USER/video/VIDEO_ID`.

**The branded MV domains are not registered or attached to the Vercel project yet.** The JavaScript resolver already recognizes the proposed hostnames, but they cannot receive public traffic until domain ownership, DNS and HTTPS are configured.

## Local development

Install the root and frontend dependencies:

```bash
npm install
npm --prefix frontend install
```

Run the resolver:

```bash
cd worker
python -m venv .venv
# Activate .venv, then install dependencies:
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

Run the frontend in another terminal:

```bash
npm --prefix frontend run dev
```

The Vite dev server proxies `/api` to `http://127.0.0.1:8000`. Cobalt is optional for local development; set `COBALT_API_URL` to your own self-hosted Cobalt API URL to enable the secondary resolver.

Or run the Docker worker:

```bash
# Put a random DOWNLOAD_TICKET_SECRET in .env first.
docker compose up -d --build
```

Test the local ticket and MV shortcut utilities:

```bash
npm test
```

## Privacy and responsible use

- No media file is written to the MediaVault container's disk.
- No video/audio is uploaded to Vercel Blob or an application database.
- The browser-side SQLite history stores activity metadata only in that visitor's browser using IndexedDB.
- Short-lived download tickets are signed with an encrypted server environment secret.
- The service only accepts configured public platform hosts and HTTPS links.
- Do not download content unless you own it or have permission; respect creator settings, copyright, privacy and each platform's terms. MediaVault does not bypass DRM, private-account controls, authentication or paywalls.

## Windows desktop app

The current web application saves through the browser's download flow or File System Access API. A standalone Windows installer is a separate product deliverable and is not part of the Vercel web deployment.

## License

MIT. See [LICENSE](./LICENSE).


### Shortcut input

The MediaVault input also accepts a bare shortcut such as `mvyoutube.com/VIDEO_ID` or `mvinstagram.com/reel/POST_ID` without requiring the visitor to type `https://`. This works in the input field on the existing site. Opening those hostnames directly in the browser address bar still requires that the domain be registered and attached to the Vercel project.


## Multi-platform resolver and YouTube limitations

MediaVault uses yt-dlp first and a private self-hosted Cobalt instance as a secondary resolver. Cobalt's current support matrix includes YouTube, Instagram, TikTok, Facebook, Reddit, Vimeo, Dailymotion, Pinterest, SoundCloud, Twitch clips, X/Twitter and more; individual service capabilities differ. See the [Cobalt support matrix](https://github.com/imputnet/cobalt/blob/main/api/README.md#supported-services).

The backend accepts only Cobalt's direct external redirect results. It rejects `tunnel` and `local-processing` results so media is not proxied through MediaVault. Cobalt's public hosted API is not intended for third-party use, so this project self-hosts the upstream API image and keeps it private behind a Vercel service binding.

The Cobalt API image is used unmodified from the upstream project and is licensed under [AGPL-3.0](https://github.com/imputnet/cobalt/blob/main/api/LICENSE); see the upstream source and license for its terms.

YouTube may still refuse requests from cloud-hosted IP addresses. Neither yt-dlp nor Cobalt guarantees extraction for every video, account setting, region, or network. When both resolvers fail, MediaVault attempts a public oEmbed metadata preview and clearly reports that no direct download format is available. MediaVault does not collect Google cookies, rotate proxies or bypass verification.

## Branded hostname status

The Vercel project currently serves only `mediavault-five.vercel.app`. `mvyoutube.com` is not attached to the project or registered in the associated Vercel account yet. Host routing is prepared for both `mvyoutube.com` and `www.mvyoutube.com`, but direct browser access requires purchasing the domain, attaching both hostnames in Vercel and completing the DNS records Vercel displays.
