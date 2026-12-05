# Site2TV

Turn any website link into a standalone, sideloadable **Android TV `.apk`** with a TV home-screen banner, fullscreen HTML5 video, and remote-friendly navigation.

**Live App:** https://site2-tv.vercel.app

## Features

- **Website Auto-Detection:** Paste or drag-and-drop any `http://` or `https://` URL to automatically extract the app name and favicon.
- **Custom TV App Branding:** Customize the TV app title, upload a custom icon, and preview the generated `320 × 180` Android TV Leanback banner live before building.
- **Built for TV Remotes:**
  - **Remote Virtual Mouse Cursor:** Navigate any site with TV D-pad arrows + edge auto-scroll, or press the **Menu** / **Info** button on your remote anytime to switch to native D-pad mode.
  - **Desktop Browser Mode:** Option to load full desktop layouts instead of cramped mobile pages.
  - **Fullscreen Video & Persistent Cookies:** Supports HTML5 fullscreen video playback and keeps sessions signed in.
- **Easy TV Sideloading:** Download the signed `.apk` directly or use the short `/d/<code>` link in the TV **Downloader** app.

## Architecture

Site2TV runs **100% free** using a **Vercel + GitHub Actions** pipeline (and can also run all-in-one locally via Docker):

1. **Static Frontend (`web/`):** Minimal light-mode SaaS UI served from Vercel (`outputDirectory: "web"`).
2. **Vercel Serverless Proxy (`api/`):** Inspects URLs (`/api/inspect`), dispatches builds to GitHub Actions (`/api/build`), polls build progress (`/api/status`), and streams the extracted `.apk` (`/d/:code` → `/api/download`).
3. **GitHub Actions Builder (`.github/workflows/build-apk.yml`):** Restores cached `template.apk` (compiling `android-template/` via Gradle only when template code changes), generates icons and `320 × 180` TV banners with `sharp`, patches `assets/site2tv.json`, `AndroidManifest.xml`, and `strings.xml` with `apktool`, and aligns/signs with `zipalign` + `apksigner`.

## Project Structure

- [`android-template/`](android-template) — Kotlin Android TV WebView template (`LEANBACK_LAUNCHER`, `VirtualCursorView`, fullscreen video, `AppConfig`).
- [`api/`](api) — Zero-dependency Node.js Vercel serverless endpoints (`health`, `inspect`, `build`, `status`, `download`).
- [`web/`](web) — Frontend HTML, CSS, and vanilla JS with live Android TV banner preview.
- [`server/`](server) — Shared APK patcher (`apkBuilder.js`), CLI entrypoint (`cliBuild.js`), Express server (`index.js`), and unit tests.
- [`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml) — GitHub Actions APK build workflow.
- [`Dockerfile`](Dockerfile) & [`docker-compose.yml`](docker-compose.yml) — Local all-in-one Docker setup.
- [`vercel.json`](vercel.json) & [`package.json`](package.json) — Vercel deployment configuration (Node.js 26.x).

## Deploy Your Own (Free on Vercel + GitHub Actions)

1. Fork or push this repository to GitHub (keep the repository **public** for unlimited free GitHub Actions minutes).
2. Create a fine-grained GitHub Personal Access Token scoped to this repository with:
   - **Actions:** Read and write
   - **Contents:** Read-only
3. Import the repository into **Vercel** (`Framework Preset: Other`, empty `Root Directory`) and add the environment variable:
   - `GITHUB_TOKEN` = your GitHub token
   - *(Optional if forked)* `GITHUB_OWNER` = your GitHub username, `GITHUB_REPO` = your repo name
4. Deploy—Vercel handles the UI and API proxy while GitHub Actions builds and signs the `.apk` files.

## Run Locally with Docker

```bash
docker compose up --build
```

Open `http://localhost:3000`. Local Docker runs the self-contained Express + `apktool` + `apksigner` server with ~1–3s APK builds.

## Run Tests

```bash
cd server
npm install
npm test
```
