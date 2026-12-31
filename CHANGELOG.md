# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/2.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.8.1] - 2026-12-31

### Changed
- Switched `.github/workflows/release.yml` from the deprecated `app-id` input (`RELEASE_APP_ID`) to `client-id` (`RELEASE_APP_CLIENT_ID`) for `actions/create-github-app-token`.

## [0.8.0] - 2026-12-31

### Added
- Optional `offlineImage` image picker (`ControlType.ResponsiveImage`) in `framer/SundayLivestream.tsx` so the offline card can display a custom background graphic with responsive `srcSet`, focal point support, a subtle readability scrim, and automatic fallback to `backgroundColor` on load error.

### Security
- Locked down `ALLOWED_ORIGINS` in `worker/wrangler.toml` to `https://lovechurch.co`, `https://www.lovechurch.co`, and `https://*.framercanvas.com`, added wildcard subdomain matching in `worker/src/index.js`, and ensured disallowed origins never receive a cached `Access-Control-Allow-Origin` header.

## [0.7.0] - 2026-12-27

### Changed
- Updated `.github/workflows/release.yml` to mint an installation token via `actions/create-github-app-token` (`RELEASE_APP_ID` / `RELEASE_APP_PRIVATE_KEY`) so automated release commits/tags can bypass branch protection on `main`.

### Added
- Support for optional service `times` and `label` on `FAST_POLL_DATES` entries (`worker/src/fast-poll-dates.js`), exposing `nextService` in the Worker response so `framer/SundayLivestream.tsx` handles both off-Sunday services (e.g. Christmas Eve) and overridden Sunday schedules (replacing default 9:00 AM / 11:00 AM ET on that Sunday).

### Security
- Removed cleartext secret logging from `scripts/get-refresh-token.mjs` when skipping automatic Cloudflare upload (resolves CodeQL `js/clear-text-logging`).
- Added explicit least-privilege `permissions: contents: read` to `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, and `.github/workflows/deploy-framer.yml` (resolves CodeQL `actions/missing-workflow-permissions`).

## [0.6.4] - 2026-12-27

### Fixed
- Set `aspectRatio: "auto"`, `minHeight: 280`, and `overflow: "hidden"` on `cardContainerStyle` in `framer/SundayLivestream.tsx` so the rounded card background wraps the offline badge and button on mobile.

## [0.6.3] - 2026-12-27

### Added
- Documented GitHub Actions Framer secrets (`FRAMER_PROJECT_URL`, `FRAMER_API_KEY`), optional `FRAMER_CODE_FILE` variable, and `FRAMER_API_KEY` rotation steps in `README.md` and `docs/SECRET_ROTATION.md`.

### Changed
- Formatted the `Checked` timestamp in the Debug Overlay (`framer/SundayLivestream.tsx`) in Eastern Time (`9:08:05 AM EST`) instead of raw UTC ISO.

### Fixed
- Included `framer/SundayLivestream.tsx` in `.github/workflows/release.yml` `git add` so `COMPONENT_VERSION` bumps from `scripts/prepare-release.mjs` are committed and tagged on each release.
- Fixed `scripts/deploy-framer.mjs` skipping `publish()`/`deploy()` after updating a code file (`getChangedPaths()` only reports page changes, not code file edits) and logged the actual matched `codeFile.name`.

## [0.6.2] - 2026-12-27

### Fixed
- Made code file lookup in `scripts/deploy-framer.mjs` case-insensitive (matching `Sundaylivestream.tsx` and `SundayLivestream.tsx`) and added optional `FRAMER_CODE_FILE` repo variable support in `.github/workflows/deploy-framer.yml`.

## [0.6.1] - 2026-12-27

### Fixed
- Fixed mobile vertical clipping on the offline and configuration-error cards in `framer/SundayLivestream.tsx` by allowing the card container to expand beyond `16:9` (`height: auto`, `minHeight: fit-content`, responsive padding/gaps).

## [0.6.0] - 2026-12-24

### Added
- Framer Server API auto-sync and safe publish/deploy workflow (`.github/workflows/deploy-framer.yml` and `scripts/deploy-framer.mjs`) with URL redaction in CI logs, draft-change guard via `getChangedPaths()`, and clean skip when Framer secrets are unset.

### Changed
- Lowered the default `pollIntervalSeconds` in [`framer/SundayLivestream.tsx`](framer/SundayLivestream.tsx) from `60` to `15` seconds to reduce switchover delay without exceeding the Worker's edge cache TTL ceiling.
- Added `console.error` logging when status fetches fail in [`framer/SundayLivestream.tsx`](framer/SundayLivestream.tsx) instead of silently swallowing errors.

### Added
- Visibility-aware polling in [`framer/SundayLivestream.tsx`](framer/SundayLivestream.tsx): pauses polling when `document.visibilityState` is `hidden` and immediately refreshes on `visibilitychange` when returning to the tab.
- 10-second `AbortController` fetch timeout in [`framer/SundayLivestream.tsx`](framer/SundayLivestream.tsx) so hung requests recover cleanly instead of leaving **Check Again** stuck on `"Checking..."`.
- Prominent **"Worker URL Not Configured"** warning state (plus `console.warn` and `.trim()`) in [`framer/SundayLivestream.tsx`](framer/SundayLivestream.tsx) when `endpointUrl` is missing, invalid, or still set to the `your-subdomain.workers.dev` placeholder—visible even when `Debug Overlay` is off.
- `showDebugInfo` (Debug Overlay) toggle, `previewState` (`auto` | `live` | `fallback` | `offline`) control, and `data-status`, `data-worker-version`, `data-poll-mode`, and `data-video-id` attributes on the root element of [`framer/SundayLivestream.tsx`](framer/SundayLivestream.tsx) (with `Enum` control types added to [`framer/framer.d.ts`](framer/framer.d.ts)).
- `COMPONENT_VERSION` constant in [`framer/SundayLivestream.tsx`](framer/SundayLivestream.tsx) (exposed as `data-component-version` on the root element and included in `console.error` logs), automatically synced by [`scripts/prepare-release.mjs`](scripts/prepare-release.mjs) on each release.

## [0.5.0] - 2026-12-24

### Added
- `cacheTtlSeconds`, `pollMode`, `version` (from `worker/package.json`), and `startedAt` fields in the Worker JSON response ([`worker/src/index.js`](worker/src/index.js)) so it is easy to verify the active polling schedule, deployed release, and stream start time at a glance.
- Special-date fast-polling override list ([`worker/src/fast-poll-dates.js`](worker/src/fast-poll-dates.js), initialized with `"12-24"` for Christmas Eve) supporting recurring `MM-DD` and one-off `YYYY-MM-DD` dates in `America/New_York` time (`15s` cache TTL from 6:00 AM–11:00 PM ET, `60s` overnight), with unit tests in [`worker/test/index.test.js`](worker/test/index.test.js).
- GitHub Actions `Deploy Worker` workflow (`.github/workflows/deploy.yml`) triggered on published non-prerelease GitHub Releases and called from `.github/workflows/release.yml` using `CLOUDFLARE_API_TOKEN`.

## [0.4.0] - 2026-12-13

### Added
- Dependabot configuration (`.github/dependabot.yml`) for weekly updates to `github-actions` (including SHA-pinned workflow actions) and `npm` dependencies in `worker/` and `framer/`.

### Changed
- Updated `scripts/get-refresh-token.mjs` with an optional `Push secrets to Cloudflare Worker now? (y/N)` prompt that pipes `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, and `YOUTUBE_REFRESH_TOKEN` to `npx wrangler secret put` via `stdin` without writing to disk.

### Added
- Secret rotation runbook (`docs/SECRET_ROTATION.md`) covering `YOUTUBE_REFRESH_TOKEN`, OAuth Client Secret, and `CLOUDFLARE_API_TOKEN` rotation, linked from `README.md`.

### Added
- Automated unit tests (`worker/test/index.test.js` via `node --test`) covering dynamic cache TTL windows, 10-minute replay filtering, `private` exclusion, `401` token refresh retry, and in-flight request coalescing.
- Local OAuth dry-run script (`scripts/check-youtube-oauth.mjs`) to verify `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, and `YOUTUBE_REFRESH_TOKEN` against `liveBroadcasts.list` without deploying or writing secrets to disk (with masked secret prompts and automatic verification inside `scripts/get-refresh-token.mjs`).

## [0.3.0] - 2026-12-13

### Added
- In-flight request coalescing in `worker/src/index.js` so concurrent cache misses within the same Worker isolate share a single YouTube API call.
- GitHub Actions `Release` workflow (`.github/workflows/release.yml`) and `scripts/prepare-release.mjs` to promote `[Unreleased]` entries, update Keep a Changelog comparison links, sync `package.json` versions, tag `vX.Y.Z`, and publish a GitHub Release.
- GitHub Actions CI workflow (`.github/workflows/ci.yml`) running Worker syntax/test/`wrangler deploy --dry-run` checks, script syntax check, and TypeScript type-checking on `framer/SundayLivestream.tsx`.
- Local TypeScript configuration (`framer/tsconfig.json`, `framer/framer.d.ts`, `framer/package.json`) for `SundayLivestream.tsx` without altering the copy-pasteable Framer component.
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

[unreleased]: https://github.com/LoveChurchProduction/sunday-livestream/compare/v0.8.1...HEAD
[0.8.1]: https://github.com/LoveChurchProduction/sunday-livestream/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/LoveChurchProduction/sunday-livestream/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/LoveChurchProduction/sunday-livestream/compare/v0.6.4...v0.7.0
[0.6.4]: https://github.com/LoveChurchProduction/sunday-livestream/compare/v0.6.3...v0.6.4
[0.6.3]: https://github.com/LoveChurchProduction/sunday-livestream/compare/v0.6.2...v0.6.3
[0.6.2]: https://github.com/LoveChurchProduction/sunday-livestream/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/LoveChurchProduction/sunday-livestream/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/LoveChurchProduction/sunday-livestream/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/LoveChurchProduction/sunday-livestream/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/LoveChurchProduction/sunday-livestream/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/LoveChurchProduction/sunday-livestream/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/LoveChurchProduction/sunday-livestream/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/LoveChurchProduction/sunday-livestream/releases/tag/v0.1.0
