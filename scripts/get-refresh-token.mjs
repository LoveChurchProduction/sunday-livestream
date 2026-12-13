/**
 * One-time helper to generate a YouTube OAuth 2.0 refresh token
 * scoped ONLY to `https://www.googleapis.com/auth/youtube.readonly`.
 *
 * Requirements: Node.js 18+ (no npm install needed).
 * Usage:
 *   node scripts/get-refresh-token.mjs
 */

import http from "node:http";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const PORT = 3000;
const REDIRECT_URI = `http://localhost:${PORT}/callback`;
const SCOPE = "https://www.googleapis.com/auth/youtube.readonly";

async function main() {
  const rl = readline.createInterface({ input, output });

  const clientId =
    process.env.YOUTUBE_CLIENT_ID ||
    (await rl.question("Enter Google OAuth Client ID: ")).trim();
  const clientSecret =
    process.env.YOUTUBE_CLIENT_SECRET ||
    (await rl.question("Enter Google OAuth Client Secret: ")).trim();

  rl.close();

  if (!clientId || !clientSecret) {
    console.error("Client ID and Client Secret are required.");
    process.exit(1);
  }

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", REDIRECT_URI);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", SCOPE);
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("prompt", "consent");

  console.log("\n1. Open this URL in your browser and sign in with the Google account that owns/manages the YouTube channel:\n");
  console.log(authUrl.toString());
  console.log(`\nWaiting for callback on ${REDIRECT_URI} ...\n`);

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url, `http://localhost:${PORT}`);
      if (reqUrl.pathname !== "/callback") {
        res.writeHead(404);
        res.end("Not found");
        return;
      }

      const error = reqUrl.searchParams.get("error");
      if (error) {
        res.writeHead(400, { "Content-Type": "text/plain" });
        res.end(`Authorization failed: ${error}`);
        console.error("Authorization failed:", error);
        server.close();
        process.exit(1);
      }

      const code = reqUrl.searchParams.get("code");
      if (!code) {
        res.writeHead(400, { "Content-Type": "text/plain" });
        res.end("Missing authorization code.");
        return;
      }

      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: REDIRECT_URI,
          grant_type: "authorization_code",
        }),
      });

      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.refresh_token) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("Failed to obtain refresh token. Check terminal output.");
        console.error("Token exchange error:", tokenData);
        server.close();
        process.exit(1);
      }

      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        "<h2>Success!</h2><p>You can close this tab and return to your terminal.</p>"
      );

      console.log("=== SUCCESS ===");
      console.log("Scope granted:", tokenData.scope);
      console.log("\nSave these three values as Cloudflare Worker secrets:\n");
      console.log(`YOUTUBE_CLIENT_ID:     ${clientId}`);
      console.log(`YOUTUBE_CLIENT_SECRET: ${clientSecret}`);
      console.log(`YOUTUBE_REFRESH_TOKEN: ${tokenData.refresh_token}`);
      console.log(
        "\nRun inside worker/:\n" +
          "  npx wrangler secret put YOUTUBE_CLIENT_ID\n" +
          "  npx wrangler secret put YOUTUBE_CLIENT_SECRET\n" +
          "  npx wrangler secret put YOUTUBE_REFRESH_TOKEN\n"
      );

      server.close();
      process.exit(0);
    } catch (err) {
      console.error("Unexpected error:", err);
      res.writeHead(500);
      res.end("Internal error");
      server.close();
      process.exit(1);
    }
  });

  server.listen(PORT);
}

main();
