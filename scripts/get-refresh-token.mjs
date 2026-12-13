/**
 * One-time helper to generate a YouTube OAuth 2.0 refresh token
 * scoped ONLY to `https://www.googleapis.com/auth/youtube.readonly`.
 *
 * Requirements: Node.js 18+ (no npm install needed).
 * Usage:
 *   node scripts/get-refresh-token.mjs
 */

import { spawn } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { platform } from "node:process";
import { promptInput, verifyYouTubeOAuth } from "./check-youtube-oauth.mjs";

const PORT = 3000;
const REDIRECT_URI = `http://localhost:${PORT}/callback`;
const SCOPE = "https://www.googleapis.com/auth/youtube.readonly";

function putWranglerSecret(key, value, cloudflareToken) {
  return new Promise((resolve, reject) => {
    const npxBin = platform === "win32" ? "npx.cmd" : "npx";
    const child = spawn(npxBin, ["wrangler", "secret", "put", key], {
      cwd: path.join(process.cwd(), "worker"),
      env: { ...process.env, CLOUDFLARE_API_TOKEN: cloudflareToken },
      stdio: ["pipe", "inherit", "inherit"],
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`wrangler secret put ${key} exited with code ${code}`));
    });

    child.stdin.write(`${value}\n`);
    child.stdin.end();
  });
}
function openBrowser(url) {
  try {
    const command =
      platform === "darwin"
        ? { bin: "open", args: [url] }
        : platform === "win32"
          ? { bin: "rundll32", args: ["url.dll,FileProtocolHandler", url] }
          : { bin: "xdg-open", args: [url] };

    const child = spawn(command.bin, command.args, {
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const clientId =
    (process.env.YOUTUBE_CLIENT_ID || "").trim() ||
    (await promptInput("Enter Google OAuth Client ID: "));
  const clientSecret =
    (process.env.YOUTUBE_CLIENT_SECRET || "").trim() ||
    (await promptInput("Enter Google OAuth Client Secret: ", { mask: true }));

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

      await verifyYouTubeOAuth({
        clientId,
        clientSecret,
        refreshToken: tokenData.refresh_token,
      });

      const answer = await promptInput(
        "\nPush secrets to Cloudflare Worker now? (y/N): "
      );
      if (/^y(es)?$/i.test(answer)) {
        const cfToken =
          (process.env.CLOUDFLARE_API_TOKEN || "").trim() ||
          (await promptInput("Enter CLOUDFLARE_API_TOKEN: ", { mask: true }));

        if (!cfToken) {
          throw new Error("CLOUDFLARE_API_TOKEN is required to push secrets.");
        }

        for (const [key, val] of [
          ["YOUTUBE_CLIENT_ID", clientId],
          ["YOUTUBE_CLIENT_SECRET", clientSecret],
          ["YOUTUBE_REFRESH_TOKEN", tokenData.refresh_token],
        ]) {
          console.log(`\nUploading ${key}...`);
          await putWranglerSecret(key, val, cfToken);
        }
        console.log("\nAll 3 secrets uploaded to Cloudflare Worker.");
      } else {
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
      }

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

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error(
        `\nPort ${PORT} is already in use. Stop the process using port ${PORT} and try again.`
      );
    } else {
      console.error("\nFailed to start local callback server:", err.message);
    }
    process.exit(1);
  });

  server.listen(PORT, () => {
    const urlStr = authUrl.toString();
    const opened = openBrowser(urlStr);
    console.log(
      opened
        ? "\nOpening Google sign-in in your browser..."
        : "\nOpen this URL in your browser and sign in with the Google account that owns/manages the YouTube channel:"
    );
    console.log(`\n${urlStr}\n`);
    console.log(`Waiting for callback on ${REDIRECT_URI} ...\n`);
  });
}

main();
