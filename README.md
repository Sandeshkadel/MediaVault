# MediaVault

MediaVault is a responsive media link analyzer and direct-to-device downloader for public media that the visitor owns or is authorized to save.

## Direct-to-device delivery

**MediaVault does not download or store video/audio bytes.**

1. The backend inspects the submitted public link using yt-dlp in metadata-only mode (`skip_download`).
2. It returns title, creator, preview, available formats and short-lived signed download tickets.
3. When a visitor selects a format, the backend re-checks the selected source format and responds with an HTTP redirect to the original source CDN.
4. The browser downloads directly from that source. The media response body is never proxied through or saved by MediaVault.

Where the browser supports the File System Access API and the source allows CORS, MediaVault can stream the source response directly into a file selected by the visitor. Otherwise, it opens the source's direct download URL in the browser. The final filename/save behavior is controlled by the source and browser; some sources may play media in a tab instead of forcing a download.

Only direct HTTPS single-file formats are offered. Separate video-only and audio-only tracks are not merged on a server. Media formats are limited to those the source actually exposes.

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
- `worker/`: FastAPI metadata-only resolver, yt-dlp, Deno and a Dockerfile.
- `vercel.json`: Vercel Services config; static frontend and Docker backend route through the same Vercel hostname.
- `frontend/js/history.js`: SQLite compiled to WebAssembly and persisted in the visitor's IndexedDB. History metadata is local to that browser; no file bytes are stored in history.

The Docker service listens on port 80 and requires the encrypted Vercel project environment variable `DOWNLOAD_TICKET_SECRET`. That variable is configured for this project. Vercel's Services container deployment builds the backend image from `worker/Dockerfile`.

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

The Vite dev server proxies `/api` to `http://127.0.0.1:8000`.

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


## YouTube verification limitation

YouTube may refuse anonymous requests from the cloud resolver with a "Sign in to confirm you're not a bot" response. yt-dlp maintainers classify this as a source-side access restriction; updating the extractor cannot guarantee that it disappears. MediaVault now attempts a public oEmbed metadata preview for this case. If it succeeds, the result is preview-only and contains no download formats. If YouTube refuses the public preview too, MediaVault returns a clear error. The service does not collect Google cookies, rotate proxies or bypass YouTube's verification.

## Branded hostname status

The Vercel project currently serves only `mediavault-five.vercel.app`. `mvyoutube.com` is not attached to the project or registered in the associated Vercel account yet. Host routing is prepared for both `mvyoutube.com` and `www.mvyoutube.com`, but direct browser access requires purchasing the domain, attaching both hostnames in Vercel and completing the DNS records Vercel displays.
