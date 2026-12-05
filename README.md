# Site2TV

Turn any website link into a standalone, sideloadable Android TV `.apk` in ~2 seconds using a pre-built Android TV WebView template + dynamic APK patching.

## Project Structure

- `android-template/` — Kotlin Android TV WebView template (`LEANBACK_LAUNCHER`, `320×180` TV banner, fullscreen HTML5 video, D-pad virtual mouse cursor toggleable via `Menu` remote key).
- `server/` — Node.js + Express API that inspects pasted URLs (`title` + favicon), generates TV banners & launcher icons with `sharp`, and patches/signs `template.apk` with `apktool`, `zipalign`, and `apksigner`.
- `web/` — Drag-and-drop web UI with live Android TV home screen preview and short-link download for the TV *Downloader* app.
- `Dockerfile` & `render.yaml` — All-in-one two-stage container (compiles `android-template` in Stage 1, runs the Node.js + Java + `apktool` + `apksigner` server in Stage 2).

## Run Locally with Docker

```bash
docker compose up --build
```

Then open `http://localhost:3000`.

## Deploy Live for Free

Because Site2TV compiles and signs real Android `.apk` files, it needs a container host (static-only hosts like GitHub Pages cannot run `apktool`/`apksigner`).

- **Render (1-Click Free Docker Web Service):** Click [Deploy to Render](https://render.com/deploy?repo=https://github.com/abhishek1734/Site2TV) (uses [`render.yaml`](render.yaml); first build compiles the Android template and takes a few minutes).
- **Hugging Face Spaces (Free Docker Space):** Create a new Space with **Docker** SDK, set `app_port: 3000` in Space settings, and push this repo.
- **Koyeb / Railway / Fly.io:** Deploy directly from the root `Dockerfile`.
