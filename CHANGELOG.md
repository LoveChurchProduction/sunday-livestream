# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-13

### Added
- Cloudflare Worker (`worker/src/index.js`) to query YouTube Data API v3 `liveBroadcasts.list` (`broadcastStatus=active`) with read-only OAuth (`youtube.readonly`) and 60-second edge caching.
- One-time OAuth 2.0 refresh token generator script (`scripts/get-refresh-token.mjs`).
- Framer Code Component (`framer/SundayLivestream.tsx`) with automatic live/offline switching, polling, and Framer property controls.
- Setup and deployment instructions in `README.md`.
- Project `.gitignore` excluding `node_modules/`, `.wrangler/`, `.dev.vars`, `.env*`, and OS metadata files.
