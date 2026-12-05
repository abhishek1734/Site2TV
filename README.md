---
title: Site2TV
emoji: 📺
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 3000
pinned: false
---

# Site2TV

Turn any website link into a standalone, sideloadable Android TV `.apk` in ~2 seconds using a pre-built Android TV WebView template + dynamic APK patching.

## Project Structure

- `android-template/` — Kotlin Android TV WebView template (`LEANBACK_LAUNCHER`, `320×180` TV banner, fullscreen HTML5 video, D-pad virtual mouse cursor toggleable via `Menu` remote key).
- `server/` — Node.js + Express API that inspects pasted URLs (`title` + favicon), generates TV banners & launcher icons with `sharp`, and patches/signs `template.apk` with `apktool`, `zipalign`, and `apksigner`.
- `web/` — Minimal SaaS web UI with live Android TV home screen preview and short-link download for the TV *Downloader* app.
- `Dockerfile` — All-in-one two-stage container (compiles `android-template` in Stage 1, runs the Node.js + Java + `apktool` + `apksigner` server in Stage 2).

## Run Locally with Docker

```bash
docker compose up --build
```

Then open `http://localhost:3000`.

## Deploy Free on Hugging Face Spaces (16 GB RAM, No Card)

1. Go to https://huggingface.co/new-space
2. Name it `site2tv`, choose **Docker** (Blank) as the Space SDK, and create it.
3. Push this repo to your Space remote (or upload/sync it):
   ```bash
   git remote add hf https://huggingface.co/spaces/<your-hf-username>/site2tv
   git push hf main
   ```
4. Once built, your live URL `https://<your-hf-username>-site2tv.hf.space` is ready with **16 GB RAM**.
