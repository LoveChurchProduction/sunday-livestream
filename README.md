# Sunday Livestream Auto-Embed (Unlisted YouTube -> Framer)

Automatically embeds your **Unlisted** YouTube livestream on `https://lovechurch.co/sundaylive` as soon as your Blackmagic Web Presenter 4K goes live—without manually editing Framer each week.

## How It Works
1. **Cloudflare Worker (`worker/`)**: Calls YouTube's `liveBroadcasts.list` (`broadcastStatus=active`, and `broadcastStatus=completed` when offline) using a read-only OAuth 2.0 refresh token (`youtube.readonly`) and caches the result at Cloudflare's edge on a dynamic TTL schedule (15s Sundays 6:00 AM–1:00 PM ET, 60s rest of Sunday, 5 min Mon–Sat, plus special-date overrides in [`worker/src/fast-poll-dates.js`](worker/src/fast-poll-dates.js)).
2. **Framer Code Component (`framer/SundayLivestream.tsx`)**: Polls the Worker on `/sundaylive`. When live, it embeds the active Unlisted stream automatically; when offline, it falls back to your most recent completed livestream (or a clean offline card).

---

## Step 1: Set Up Google Cloud OAuth (Read-Only)

1. Go to [Google Cloud Console](https://console.cloud.google.com/) signed in with your **Google Workspace for Nonprofits** account.
2. [Create a new project](https://console.cloud.google.com/projectcreate) (e.g., `lovechurch-livestream`).
3. Enable the **YouTube Data API v3**:
   * Open the [YouTube Data API v3 Library page](https://console.cloud.google.com/apis/library/youtube.googleapis.com) and click **Enable**.
4. Configure the **OAuth Consent Screen**:
   * Open [Google Auth Platform -> Branding](https://console.cloud.google.com/auth/branding), fill in App Name (e.g., `Sunday Livestream Embed`) and your support email.
   * Open [Google Auth Platform -> Audience](https://console.cloud.google.com/auth/audience) and set **User Type** to **Internal** (Google Workspace only).
     * This scopes the OAuth app strictly to users inside your Google Workspace organization, skips Google's external app verification, and prevents refresh tokens from expiring every 7 days.
   * Open [Google Auth Platform -> Data Access](https://console.cloud.google.com/auth/scopes), click **Add or remove scopes**, and add **only**:
     `https://www.googleapis.com/auth/youtube.readonly`
     *(Read-only YouTube access—cannot upload, edit, delete, or access Gmail/Drive/Calendar. For extra least-privilege, you can authorize Step 2 using a dedicated Workspace user that only has YouTube channel Manager/Viewer permissions rather than a Super Admin.)*
5. Create an **OAuth Client ID**:
   * Open [Google Auth Platform -> Clients](https://console.cloud.google.com/auth/clients) and click **Create Client**.
   * Application type: **Web application**
   * Name: `Livestream Token Helper`
   * Authorized redirect URIs: add `http://localhost:3000/callback`
   * Copy the **Client ID** and **Client Secret**.

---

## Step 2: Generate the Refresh Token

Requires **Node.js 20+** (e.g., via `fnm` or `brew install node` on macOS). Step 2 uses only built-in Node APIs (`npm install` is only needed in Step 3 for Wrangler).

1. From the root of this repo, run:
   ```bash
   node scripts/get-refresh-token.mjs
   ```
2. Paste your **Client ID** and **Client Secret** when prompted.
3. Open the printed URL in your browser and sign in with the Google account that owns/manages your church's YouTube channel.
   > **Brand Account note:** If your YouTube channel is a Brand Account, Google will ask you to pick either your personal profile or the church's Brand Account/channel during sign-in—select the **church channel**.
4. Approve the read-only permission. Your terminal will print your `YOUTUBE_REFRESH_TOKEN`.

---

## Step 3: Deploy the Cloudflare Worker

1. Create a free [Cloudflare](https://dash.cloudflare.com/) account if you don't have one.
2. Create a **scoped Cloudflare API Token** (preferable to `wrangler login`, which requests broad OAuth permissions):
   * Open this pre-filled [Create Scoped Cloudflare API Token](https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22account_settings%22%2C%22type%22%3A%22read%22%7D%2C%7B%22key%22%3A%22workers_scripts%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22workers_tail%22%2C%22type%22%3A%22read%22%7D%5D&accountId=*) link (or go to [Cloudflare API Tokens](https://dash.cloudflare.com/profile/api-tokens) -> **Create Token -> Create Custom Token**).
   * Name it with today's ISO date (e.g., `Sunday Livestream Deploy YYYY-MM-DD`).
   * Verify it grants only:
     * **Account -> Account Settings -> Read**
     * **Account -> Workers Scripts -> Edit**
     * **Account -> Workers Tail -> Read** *(allows `npx wrangler tail`)*
   * Scope **Account Resources** to your account, create the token, and set it in your terminal session:
     * **macOS (`zsh` / `bash`):**
       ```bash
       export CLOUDFLARE_API_TOKEN="your-scoped-api-token"
       ```
     * **Windows (PowerShell):**
       ```powershell
       $env:CLOUDFLARE_API_TOKEN = "your-scoped-api-token"
       ```
3. Install dependencies and store your YouTube OAuth credentials as encrypted Worker secrets:
   ```bash
   cd worker
   npm install
   npx wrangler secret put YOUTUBE_CLIENT_ID
   npx wrangler secret put YOUTUBE_CLIENT_SECRET
   npx wrangler secret put YOUTUBE_REFRESH_TOKEN
   ```
4. Deploy the Worker:
   ```bash
   npx wrangler deploy
   ```
5. Note the deployed URL printed by Wrangler (e.g., `https://sunday-livestream-worker.<your-subdomain>.workers.dev`).
6. Test it in your browser or terminal—you should see JSON like:
   ```json
   {
     "live": false,
     "videoId": null,
     "title": null,
     "privacyStatus": null,
     "startedAt": null,
     "fallback": {
       "videoId": "PREVIOUS_VIDEO_ID",
       "title": "Last Sunday Service",
       "endedAt": "2026-12-06T17:15:00Z",
       "privacyStatus": "unlisted"
     },
     "cacheTtlSeconds": 15,
     "pollMode": "sunday-service",
     "version": "0.4.0",
     "checkedAt": "2026-12-13T16:15:00.000Z"
   }
   ```

*(Optional)* Once tested, you can lock down CORS in [`worker/wrangler.toml`](worker/wrangler.toml) by changing `ALLOWED_ORIGINS = "*"` to `ALLOWED_ORIGINS = "https://lovechurch.co,https://www.lovechurch.co"` and running `npx wrangler deploy` again (note: Framer's in-editor preview uses a `framercanvas.com` origin, so keep `*` if you want live previews inside the Framer editor).

---

## Step 4: Add the Component in Framer

1. Open your project in [Framer](https://framer.com/projects) and go to the **Assets** panel -> **Code** -> click **+** to create a new Code File named `SundayLivestream`.
2. Replace the default code with the entire contents of [`framer/SundayLivestream.tsx`](framer/SundayLivestream.tsx) and save (`Ctrl+S` / `Cmd+S`).
3. Create a test page `/sundaylive-test` (or duplicate your `/sundaylive` page) so you don't disrupt the live page while testing, and drag **SundayLivestream** onto the canvas.
4. Set its width to fill your player container (the component automatically maintains a `16:9` aspect ratio).
5. In Framer's right-hand properties panel:
   * **Worker URL**: Paste your `https://sunday-livestream-worker.<your-subdomain>.workers.dev` URL.
   * Configure **Fallback Replay** (on by default), **Replay Badge**, **Offline Title/Subtitle**, colors, and **Poll Interval** (default `15` seconds).
6. **Publish** your Framer site and verify `/sundaylive-test` before replacing the embed on `/sundaylive`.

---

## Step 5: Test Before Sunday

1. Start an **Unlisted** test stream from your Blackmagic Web Presenter 4K and confirm it is live in [YouTube Studio](https://studio.youtube.com/) (note: the Worker intentionally ignores **Private** streams so private rehearsals don't appear on `/sundaylive-test` or `/sundaylive`).
2. Wait up to 60 seconds (the edge cache TTL) and open [lovechurch.co/sundaylive-test](https://lovechurch.co/sundaylive-test)—the YouTube player will appear automatically.
3. Stop the test stream; within ~60 seconds, [lovechurch.co/sundaylive-test](https://lovechurch.co/sundaylive-test) will switch to the completed stream replay (or offline state).
4. Once verified, replace the manual embed on [lovechurch.co/sundaylive](https://lovechurch.co/sundaylive) with **SundayLivestream** and republish.

---

## Maintenance & Secret Rotation

### GitHub Actions Auto-Deploy (Secrets & Variables)
When running the **Release** workflow for a non-prerelease version, GitHub Actions automatically deploys both the Cloudflare Worker (`.github/workflows/deploy.yml`) and the Framer Code Component (`.github/workflows/deploy-framer.yml`).

* **[GitHub Actions Secrets](https://github.com/LoveChurchProduction/sunday-livestream/settings/secrets/actions):**
  * `RELEASE_APP_CLIENT_ID`: Client ID of your org GitHub App (`Contents: Read & Write`, added to `Protect Main` bypass list so `release.yml` can push release commits/tags).
  * `RELEASE_APP_PRIVATE_KEY`: Private key `.pem` contents for the release GitHub App.
  * `CLOUDFLARE_API_TOKEN`: Scoped Cloudflare API Token (`Account Settings: Read`, `Workers Scripts: Edit`, `Workers Tail: Read`).
  * `FRAMER_PROJECT_URL`: Your Framer project URL (`https://framer.com/projects/...`).
  * `FRAMER_API_KEY`: Your Framer Server API key (from Framer Project Settings). If `FRAMER_PROJECT_URL` or `FRAMER_API_KEY` is unset, Framer sync/deploy skips cleanly.
* **[GitHub Actions Variables](https://github.com/LoveChurchProduction/sunday-livestream/settings/variables/actions):**
  * `FRAMER_CODE_FILE` *(optional)*: Target Code File name in Framer (defaults to `SundayLivestream.tsx`; matched case-insensitively).

### Special Service Dates & Schedule Overrides
To put non-Sunday or evening services (like Christmas Eve or Good Friday) on the faster polling schedule—or override a Sunday's service times—edit [`worker/src/fast-poll-dates.js`](worker/src/fast-poll-dates.js):

```js
export const FAST_POLL_DATES = [
  { date: "12-24", times: ["14:30", "16:15", "18:00"], label: "Christmas Eve" },
  // { date: "2026-12-06", times: ["08:00", "09:30"], label: "Special Sunday Schedule" },
  // { date: "2027-03-26", times: ["19:00"], label: "Good Friday" },
];
```

- **`MM-DD`**: repeats every year.
- **`YYYY-MM-DD`**: applies to a single date only.
- **`times` & `label`** *(optional)*: 24-hour `HH:MM` Eastern times (`America/New_York`) fed into the Framer countdown. When set on a Sunday, they replace the default `9:00 AM` & `11:00 AM` times for that date.
- Listed dates use a **15s** edge cache TTL from **6:00 AM–11:00 PM ET** and **60s** overnight to stay safely within YouTube's 10,000 units/day API quota.
- After merging to `main`, publishing a GitHub Release automatically deploys the updated Worker via [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).

### Secret Rotation
See [docs/SECRET_ROTATION.md](docs/SECRET_ROTATION.md) for step-by-step instructions on rotating `YOUTUBE_REFRESH_TOKEN` and `CLOUDFLARE_API_TOKEN`.
