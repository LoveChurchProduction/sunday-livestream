# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Root `.node-version` (`22`) so `fnm --use-on-cd` automatically activates Node 22 when entering the repository.

### Changed
- Updated `scripts/get-refresh-token.mjs` to auto-open the Google OAuth URL in the default browser (macOS/Windows/Linux) and print a clear error if port `3000` is already in use.

## [0.2.0] - 2026-12-13

### Changed
- Added dynamic edge cache TTL in `worker/src/index.js`: 15 seconds on Sundays from 6:00 AM–1:00 PM ET, 60 seconds for the rest of Sunday, and 5 minutes (300s) Monday–Saturday.
- Filtered out completed broadcasts shorter than 10 minutes (or missing start/end timestamps) from the replay fallback in `worker/src/index.js` so brief encoder tests do not overwrite the previous service.

### Added
- Live countdown to the next Sunday service (9:00 AM and 11:00 AM Eastern Time, DST-aware) in `framer/SundayLivestream.tsx` when the offline card is shown.
- Previous completed livestream fallback (`fallback.videoId`) in `worker/src/index.js` when no stream is currently active (excluding `private` broadcasts).
- `Fallback Replay` and `Replay Badge` property controls in `framer/SundayLivestream.tsx` to display the most recent completed livestream when offline, while continuing to poll for the next live stream.

## [0.1.0] - 2026-12-13

### Added
- Cloudflare Worker (`worker/src/index.js`) to query YouTube Data API v3 `liveBroadcasts.list` (`broadcastStatus=active`) with read-only OAuth (`youtube.readonly`) and 60-second edge caching.
- One-time OAuth 2.0 refresh token generator script (`scripts/get-refresh-token.mjs`).
- Framer Code Component (`framer/SundayLivestream.tsx`) with automatic live/offline switching, polling, and Framer property controls.
- Setup and deployment instructions in `README.md`.
- Project `.gitignore` excluding `node_modules/`, `.wrangler/`, `.dev.vars`, `.env*`, and OS metadata files.
