# Sunday Livestream Auto-Embed (Unlisted YouTube -> Framer)

Automatically embeds your **Unlisted** YouTube livestream on `https://lovechurch.co/sundaylive` as soon as your Blackmagic Web Presenter 4K goes live—without manually editing Framer each week.

## How It Works
1. **Cloudflare Worker (`worker/`)**: Calls YouTube's `liveBroadcasts.list` (`broadcastStatus=active`) using a read-only OAuth 2.0 refresh token (`youtube.readonly`) and caches the result at Cloudflare's edge for **60 seconds**.
2. **Framer Code Component (`framer/SundayLivestream.tsx`)**: Polls the Worker on `/sundaylive`. When live, it embeds the active Unlisted stream automatically; when offline, it displays a clean placeholder with a "Check Again" button.

---

## Step 1: Set Up Google Cloud OAuth (Read-Only)

1. Go to [Google Cloud Console](https://console.cloud.google.com/) signed in with your **Google Workspace for Nonprofits** account.
2. Create a new project (e.g., `lovechurch-livestream`).
3. Enable the **YouTube Data API v3**:
   * Go to **APIs & Services -> Library**, search for **YouTube Data API v3**, and click **Enable**.
4. Configure the **OAuth Consent Screen**:
   * Go to **Google Auth Platform -> Branding / Audience** (or **APIs & Services -> OAuth consent screen**).
   * Select **Internal** as the User Type (available on Google Workspace—this keeps the app private to your org and prevents refresh tokens from expiring every 7 days).
   * Fill in App Name (e.g., `Sunday Livestream Embed`) and your support email.
   * Under **Data Access / Scopes**, add only:
     `https://www.googleapis.com/auth/youtube.readonly`
5. Create an **OAuth Client ID**:
   * Go to **Clients -> Create Client** (or **Credentials -> Create Credentials -> OAuth client ID**).
   * Application type: **Web application**
   * Name: `Livestream Token Helper`
   * Authorized redirect URIs: add `http://localhost:3000/callback`
   * Copy the **Client ID** and **Client Secret**.

---

## Step 2: Generate the Refresh Token

Requires **Node.js 18+** (no `npm install` needed).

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
2. Install Wrangler dependencies and log in:
   ```bash
   cd worker
   npm install
   npx wrangler login
   ```
3. Store your OAuth credentials as encrypted Worker secrets:
   ```bash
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
     "checkedAt": "2026-12-13T16:15:00.000Z"
   }
   ```

*(Optional)* Once tested, you can lock down CORS in `worker/wrangler.toml` by changing `ALLOWED_ORIGINS = "*"` to `ALLOWED_ORIGINS = "https://lovechurch.co,https://www.lovechurch.co"` and running `npx wrangler deploy` again (note: Framer's in-editor preview uses a `framercanvas.com` origin, so keep `*` if you want live previews inside the Framer editor).

---

## Step 4: Add the Component in Framer

1. Open your Framer project and go to the **Assets** panel -> **Code** -> click **+** to create a new Code File named `SundayLivestream`.
2. Replace the default code with the entire contents of [`framer/SundayLivestream.tsx`](framer/SundayLivestream.tsx) and save (`Ctrl+S` / `Cmd+S`).
3. Open your `/sundaylive` page, remove the old manual YouTube Embed, and drag **SundayLivestream** onto the canvas.
4. Set its width to fill your player container (the component automatically maintains a `16:9` aspect ratio).
5. In Framer's right-hand properties panel:
   * **Worker URL**: Paste your `https://sunday-livestream-worker.<your-subdomain>.workers.dev` URL.
   * Customize **Offline Title**, **Offline Subtitle**, colors, and **Poll Interval** (default `60` seconds).
6. **Publish** your Framer site.

---

## Step 5: Test Before Sunday

1. Start an **Unlisted** test stream from your Blackmagic Web Presenter 4K (note: the Worker intentionally ignores **Private** streams so private rehearsals don't appear on `/sundaylive`).
2. Wait up to 60 seconds (the edge cache TTL) and load `/sundaylive`—the YouTube player will appear automatically.
3. Stop the test stream; within ~60 seconds, `/sundaylive` will return to the offline state.
