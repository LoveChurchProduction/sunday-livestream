# Secret Rotation Runbook

Use this runbook whenever:
* A team member with Google Workspace or Cloudflare access leaves or changes roles.
* The Google Workspace user that authorized YouTube changes their password or resets sessions (which can revoke OAuth refresh tokens).
* A token may have been exposed, or during periodic security hygiene.

> **Security rule:** Never write secrets to `.dev.vars`, `wrangler.toml`, or any file inside this repository. Because Cloudflare Worker secrets are write-only and Google Cloud hides Client Secrets after creation, **always rotate the Client Secret and Refresh Token together** if you don't have the existing Client Secret on hand.

### Contents
* [1. Rotate YouTube OAuth Credentials](#1-rotate-youtube-oauth-credentials-youtube_client_secret--youtube_refresh_token)
  * [A. Create a new Google OAuth Client Secret](#a-create-a-new-google-oauth-client-secret)
  * [B. Generate, verify, and upload the new secrets](#b-generate-verify-and-upload-the-new-secrets)
  * [C. Verify the live Worker endpoint](#c-verify-the-live-worker-endpoint)
  * [D. Delete the old Google Client Secret & revoke departed access](#d-delete-the-old-google-client-secret--revoke-departed-access)
* [2. Rotate `CLOUDFLARE_API_TOKEN`](#2-rotate-cloudflare_api_token)
* [3. Rotate `FRAMER_API_KEY`](#3-rotate-framer_api_key)
* [4. Sunday Morning Emergency Check](#4-sunday-morning-emergency-check)

---

## 1. Rotate YouTube OAuth Credentials (`YOUTUBE_CLIENT_SECRET` + `YOUTUBE_REFRESH_TOKEN`)

### A. Create a new Google OAuth Client Secret
1. Open [Google Auth Platform -> Clients](https://console.cloud.google.com/auth/clients) and select your `Livestream Token Helper` client.
2. Copy the **Client ID** (always visible here).
3. Click **Add Secret** to generate a new Client Secret (keep the old one active temporarily so there is zero downtime until Step D).

### B. Generate, verify, and upload the new secrets
Set a scoped `CLOUDFLARE_API_TOKEN` in your terminal session (or let the script prompt for it; see [Section 2](#2-rotate-cloudflare_api_token) if you need a new one):
* **macOS (`zsh` / `bash`):** `export CLOUDFLARE_API_TOKEN="your-scoped-api-token"`
* **Windows (PowerShell):** `$env:CLOUDFLARE_API_TOKEN = "your-scoped-api-token"`

From the repo root (requires Node 20+):

```bash
node scripts/get-refresh-token.mjs
```

1. Enter your **Client ID** and the new **Client Secret** (masked in the terminal).
2. Sign in with the Google Workspace account that owns/manages the church's YouTube channel (select the church's **Brand Account**, if prompted).
3. The script automatically runs `verifyYouTubeOAuth` against `liveBroadcasts.list`—confirm you see `All OAuth and YouTube API checks passed.`
4. Answer **`y`** when asked `Push secrets to Cloudflare Worker now? (y/N):`—the script pipes `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, and `YOUTUBE_REFRESH_TOKEN` directly to `npx wrangler secret put` via `stdin` with zero disk writes.

### C. Verify the live Worker endpoint
Wait for the current edge cache TTL to expire (**15s** on Sunday 6:00 AM–1:00 PM ET, **60s** rest of Sunday, or up to **5 minutes** Mon–Sat) and confirm HTTP `200` (not `502`):
* **macOS:** `curl -i https://<your-worker>.workers.dev`
* **Windows (PowerShell):** `Invoke-RestMethod https://<your-worker>.workers.dev`

### D. Delete the old Google Client Secret & revoke departed access
1. Return to [Google Auth Platform -> Clients](https://console.cloud.google.com/auth/clients) and **Delete** the old Client Secret.
2. If a team member left, remove their YouTube channel permissions in [YouTube Studio -> Settings -> Permissions](https://studio.youtube.com/).
3. If the Workspace account itself was compromised, revoke app tokens under [Google Account -> Third-party apps & services](https://myaccount.google.com/permissions).

---

## 2. Rotate `CLOUDFLARE_API_TOKEN`

### A. Create a new scoped token
1. Open this pre-filled [Create Scoped Cloudflare API Token](https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22account_settings%22%2C%22type%22%3A%22read%22%7D%2C%7B%22key%22%3A%22workers_scripts%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22workers_tail%22%2C%22type%22%3A%22read%22%7D%5D&accountId=*) link (or go to [Cloudflare API Tokens](https://dash.cloudflare.com/profile/api-tokens) -> **Create Token -> Create Custom Token**).
2. Name the token with today's ISO date (e.g., `Sunday Livestream Deploy YYYY-MM-DD`) so it won't collide with the existing token.
3. Verify it grants only:
   * **Account -> Account Settings -> Read**
   * **Account -> Workers Scripts -> Edit**
   * **Account -> Workers Tail -> Read** *(allows `npx wrangler tail`)*
4. Restrict **Account Resources** to your Cloudflare account, then create and copy the new token.

### B. Update GitHub Actions (if auto-deploy is enabled)
* Update the `CLOUDFLARE_API_TOKEN` secret in [GitHub Actions Secrets](https://github.com/LoveChurchProduction/sunday-livestream/settings/secrets/actions).

### C. Revoke the old token
1. Return to [Cloudflare API Tokens](https://dash.cloudflare.com/profile/api-tokens).
2. On the old token, click **`...` -> Revoke**.

---

## 3. Rotate `FRAMER_API_KEY`

1. Open your project in [Framer](https://framer.com/projects) -> **Project Settings -> API Keys** and generate a new Server API key.
2. Update `FRAMER_API_KEY` (and `FRAMER_PROJECT_URL` if the project ever moves) in [GitHub Actions Secrets](https://github.com/LoveChurchProduction/sunday-livestream/settings/secrets/actions).
3. Revoke/delete the old API key in Framer **Project Settings -> API Keys**.

---

## 4. Sunday Morning Emergency Check
If `/sundaylive` shows offline while a stream is running:
1. Hit your Worker URL directly—if it returns HTTP `502` (`"Unable to check livestream status"`), the `YOUTUBE_REFRESH_TOKEN` was likely revoked (e.g., after a password change).
2. Run [Section 1A](#a-create-a-new-google-oauth-client-secret) -> [1B](#b-generate-verify-and-upload-the-new-secrets) -> [1C](#c-verify-the-live-worker-endpoint) -> [1D](#d-delete-the-old-google-client-secret--revoke-departed-access) above (~3 minutes total). No Framer republish is required.
