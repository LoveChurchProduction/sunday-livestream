/**
 * Local dry-run check for YouTube OAuth 2.0 credentials.
 *
 * Verifies YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, and YOUTUBE_REFRESH_TOKEN
 * against Google's token endpoint and YouTube Data API v3 `liveBroadcasts.list`
 * without deploying the Cloudflare Worker or writing secrets to disk.
 *
 * Reads credentials from environment variables or prompts interactively
 * (with secret values masked).
 *
 * Usage:
 *   node scripts/check-youtube-oauth.mjs
 */

import readline from "node:readline";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";

const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const ACTIVE_ENDPOINT =
  "https://www.googleapis.com/youtube/v3/liveBroadcasts?part=id,snippet,status&broadcastStatus=active";
const COMPLETED_ENDPOINT =
  "https://www.googleapis.com/youtube/v3/liveBroadcasts?part=id,snippet,status&broadcastStatus=completed&maxResults=5";

export function promptInput(questionText, { mask = false } = {}) {
  return new Promise((resolve) => {
    let muted = false;
    const mutableStdout = new Writable({
      write(chunk, encoding, callback) {
        if (!muted) {
          process.stdout.write(chunk, encoding);
        }
        callback();
      },
    });

    const rl = readline.createInterface({
      input: process.stdin,
      output: mutableStdout,
      terminal: true,
    });

    rl.question(questionText, (answer) => {
      rl.close();
      if (mask) {
        process.stdout.write("\n");
      }
      resolve(answer.trim());
    });

    if (mask) {
      muted = true;
    }
  });
}

async function getCredentials() {
  let clientId = (process.env.YOUTUBE_CLIENT_ID || "").trim();
  let clientSecret = (process.env.YOUTUBE_CLIENT_SECRET || "").trim();
  let refreshToken = (process.env.YOUTUBE_REFRESH_TOKEN || "").trim();

  if (!clientId) {
    clientId = await promptInput("Enter YOUTUBE_CLIENT_ID: ");
  }
  if (!clientSecret) {
    clientSecret = await promptInput("Enter YOUTUBE_CLIENT_SECRET: ", {
      mask: true,
    });
  }
  if (!refreshToken) {
    refreshToken = await promptInput("Enter YOUTUBE_REFRESH_TOKEN: ", {
      mask: true,
    });
  }

  if (!clientId || !clientSecret || !refreshToken) {
    console.error(
      "Missing credentials. Provide YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, and YOUTUBE_REFRESH_TOKEN."
    );
    process.exit(1);
  }

  return { clientId, clientSecret, refreshToken };
}

async function fetchJson(url, accessToken) {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(
      `YouTube API error (${res.status}): ${data?.error?.message || JSON.stringify(data)}`
    );
  }
  return data;
}

export async function verifyYouTubeOAuth({
  clientId,
  clientSecret,
  refreshToken,
}) {
  console.log("\n1. Exchanging refresh token for access token...");
  const tokenRes = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(
      `Token refresh failed: ${tokenData?.error_description || tokenData?.error || tokenRes.status}`
    );
  }

  console.log(
    "   OK (expires in %ds, scope: %s)",
    tokenData.expires_in,
    tokenData.scope || "unknown"
  );

  console.log("2. Querying active broadcasts...");
  const activeData = await fetchJson(ACTIVE_ENDPOINT, tokenData.access_token);
  const activeItems = activeData.items || [];
  console.log(`   Found ${activeItems.length} active broadcast(s).`);
  for (const item of activeItems) {
    console.log(
      `   - [${item.status?.privacyStatus || "unknown"}] ${item.id}: ${item.snippet?.title || "(untitled)"}`
    );
  }

  console.log("3. Querying recent completed broadcasts...");
  const completedData = await fetchJson(
    COMPLETED_ENDPOINT,
    tokenData.access_token
  );
  const completedItems = completedData.items || [];
  console.log(
    `   Found ${completedItems.length} recent completed broadcast(s).`
  );
  for (const item of completedItems) {
    console.log(
      `   - [${item.status?.privacyStatus || "unknown"}] ${item.id}: ${item.snippet?.title || "(untitled)"}`
    );
  }

  console.log("\nAll OAuth and YouTube API checks passed.");
}

async function main() {
  const creds = await getCredentials();
  await verifyYouTubeOAuth(creds);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((err) => {
    console.error("\nCheck failed:", err.message);
    process.exit(1);
  });
}
