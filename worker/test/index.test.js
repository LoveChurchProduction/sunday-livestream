import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { FAST_POLL_DATES } from "../src/fast-poll-dates.js";
import worker, {
  getCacheTtlSeconds,
  getNextService,
  getPollSettings,
  normalizeFastPollDates,
  pickLatestCompleted,
} from "../src/index.js";

const require = createRequire(import.meta.url);
const { version: WORKER_VERSION } = require("../package.json");

const ENV = {
  YOUTUBE_CLIENT_ID: "test-client-id",
  YOUTUBE_CLIENT_SECRET: "test-client-secret",
  YOUTUBE_REFRESH_TOKEN: "test-refresh-token",
  ALLOWED_ORIGINS: "*",
};

function createMockCtx() {
  const pending = [];
  return {
    waitUntil(promise) {
      pending.push(promise);
    },
    async flush() {
      await Promise.all(pending);
    },
  };
}

function makeBroadcast({
  id,
  title = "Sunday Service",
  privacyStatus = "unlisted",
  startTime = "2026-12-06T14:00:00Z",
  endTime = "2026-12-06T15:15:00Z",
}) {
  return {
    id,
    snippet: {
      title,
      actualStartTime: startTime,
      actualEndTime: endTime,
    },
    status: { privacyStatus },
  };
}

describe("getCacheTtlSeconds", () => {
  it("returns 15s on Sunday between 6:00 AM and 1:00 PM ET (EST)", () => {
    // 2026-12-13 is Sunday in EST (UTC-5): 11:00Z = 6:00 AM ET, 17:59Z = 12:59 PM ET
    assert.equal(getCacheTtlSeconds(new Date("2026-12-13T11:00:00Z")), 15);
    assert.equal(getCacheTtlSeconds(new Date("2026-12-13T17:59:00Z")), 15);
  });

  it("returns 60s on Sunday outside 6:00 AM - 1:00 PM ET", () => {
    assert.equal(getCacheTtlSeconds(new Date("2026-12-13T10:59:00Z")), 60);
    assert.equal(getCacheTtlSeconds(new Date("2026-12-13T18:00:00Z")), 60);
  });

  it("returns 300s on Monday through Saturday", () => {
    // 2026-12-16 is Wednesday
    assert.equal(getCacheTtlSeconds(new Date("2026-12-16T15:00:00Z")), 300);
  });

  it("uses faster polling on recurring MM-DD override dates (e.g. Christmas Eve)", () => {
    // 2026-12-24 is Thursday in EST (UTC-5)
    // 10:59Z = 5:59 AM ET, 11:00Z = 6:00 AM ET, 22:00Z = 5:00 PM ET
    // 2026-12-25T03:59Z = 2026-12-24 10:59 PM ET, 04:00Z = 11:00 PM ET
    // Uses default FAST_POLL_DATES (includes "12-24")
    assert.equal(getCacheTtlSeconds(new Date("2026-12-24T10:59:00Z")), 60);
    assert.equal(getCacheTtlSeconds(new Date("2026-12-24T11:00:00Z")), 15);
    assert.equal(getCacheTtlSeconds(new Date("2026-12-24T22:00:00Z")), 15);
    assert.equal(getCacheTtlSeconds(new Date("2026-12-25T03:59:00Z")), 15);
    assert.equal(getCacheTtlSeconds(new Date("2026-12-25T04:00:00Z")), 60);
    // Neighboring day (Dec 23) stays on weekday TTL
    assert.equal(getCacheTtlSeconds(new Date("2026-12-23T22:00:00Z")), 300);
  });

  it("supports one-off YYYY-MM-DD override dates and ignores other years", () => {
    // 2027-03-26 is Friday in EDT (UTC-4): 21:00Z = 5:00 PM ET
    assert.equal(
      getCacheTtlSeconds(new Date("2027-03-26T21:00:00Z"), [
        " 12-24 ",
        "",
        "2027-03-26",
      ]),
      15
    );
    // 2028-03-26 is Sunday at 5:00 PM ET (should use normal Sunday off-peak 60s)
    assert.equal(
      getCacheTtlSeconds(new Date("2028-03-26T21:00:00Z"), ["2027-03-26"]),
      60
    );
    // 2029-03-26 is Monday at 5:00 PM ET (should use weekday 300s)
    assert.equal(
      getCacheTtlSeconds(new Date("2029-03-26T21:00:00Z"), ["2027-03-26"]),
      300
    );
  });

  it("extends fast polling into Sunday afternoon/evening when overridden", () => {
    // 2026-12-13 is Sunday in EST: 22:00Z = 5:00 PM ET
    assert.equal(
      getCacheTtlSeconds(new Date("2026-12-13T22:00:00Z"), ["12-13"]),
      15
    );
  });
});

describe("getPollSettings", () => {
  it("reports pollMode alongside ttlSeconds", () => {
    assert.deepEqual(getPollSettings(new Date("2026-12-13T11:00:00Z")), {
      ttlSeconds: 15,
      pollMode: "sunday-service",
    });
    assert.deepEqual(getPollSettings(new Date("2026-12-13T18:00:00Z")), {
      ttlSeconds: 60,
      pollMode: "sunday-offpeak",
    });
    assert.deepEqual(getPollSettings(new Date("2026-12-16T15:00:00Z")), {
      ttlSeconds: 300,
      pollMode: "weekday",
    });
    assert.deepEqual(getPollSettings(new Date("2026-12-24T22:00:00Z")), {
      ttlSeconds: 15,
      pollMode: "override-fast",
    });
    assert.deepEqual(getPollSettings(new Date("2026-12-24T10:59:00Z")), {
      ttlSeconds: 60,
      pollMode: "override-offpeak",
    });
  });
});

function isValidCalendarDate(dateStr) {
  if (/^\d{2}-\d{2}$/.test(dateStr)) {
    const [m, d] = dateStr.split("-").map(Number);
    const probe = new Date(Date.UTC(2024, m - 1, d)); // leap year allows 02-29
    return probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const probe = new Date(Date.UTC(y, m - 1, d));
    return (
      probe.getUTCFullYear() === y &&
      probe.getUTCMonth() === m - 1 &&
      probe.getUTCDate() === d
    );
  }
  return false;
}

describe("FAST_POLL_DATES config", () => {
  it("contains only unique valid dates, 24h HH:MM times, and optional non-empty labels", () => {
    assert.ok(Array.isArray(FAST_POLL_DATES));
    const seenDates = new Set();
    for (const entry of FAST_POLL_DATES) {
      const isString = typeof entry === "string";
      const isObject =
        entry !== null && typeof entry === "object" && !Array.isArray(entry);
      assert.ok(isString || isObject, `Invalid entry: ${JSON.stringify(entry)}`);

      const dateStr = isString ? entry.trim() : String(entry.date || "").trim();
      assert.ok(
        isValidCalendarDate(dateStr),
        `Invalid FAST_POLL_DATES date: "${dateStr}"`
      );
      assert.ok(
        !seenDates.has(dateStr),
        `Duplicate FAST_POLL_DATES entry: "${dateStr}"`
      );
      seenDates.add(dateStr);

      if (isObject) {
        if (entry.times !== undefined) {
          assert.ok(
            Array.isArray(entry.times) && entry.times.length > 0,
            `times must be a non-empty array for ${dateStr}`
          );
          for (const t of entry.times) {
            const m = String(t).trim().match(/^(\d{2}):(\d{2})$/);
            assert.ok(m, `Invalid HH:MM time "${t}" for ${dateStr}`);
            assert.ok(
              Number(m[1]) <= 23 && Number(m[2]) <= 59,
              `Out-of-range time "${t}" for ${dateStr}`
            );
          }
        }
        if (entry.label !== undefined) {
          assert.ok(
            typeof entry.label === "string" && entry.label.trim().length > 0,
            `label must be a non-empty string for ${dateStr}`
          );
        }
      }
    }
  });
});

describe("normalizeFastPollDates", () => {
  it("keeps valid MM-DD, YYYY-MM-DD, and object entries and ignores invalid values", () => {
    const parsed = normalizeFastPollDates([
      "12-24",
      " 2027-03-26 ",
      { date: "04-02", times: ["19:00"], label: "Good Friday" },
      "invalid",
      "12/25",
      "",
    ]);
    assert.deepEqual([...parsed], ["12-24", "2027-03-26", "04-02"]);
  });
});

describe("getNextService", () => {
  it("returns the earliest upcoming special service in EST and EDT", () => {
    const dates = [
      "12-24",
      { date: "12-24", times: ["17:00", "19:00"], label: "Christmas Eve" },
      { date: "2027-03-26", times: ["19:00"], label: "Good Friday" },
    ];

    const first = getNextService(new Date("2026-12-24T20:00:00Z"), dates);
    assert.deepEqual(first, {
      startsAt: "2026-12-24T22:00:00.000Z",
      label: "Christmas Eve",
      isOverride: true,
    });

    const second = getNextService(new Date("2026-12-24T22:30:00Z"), dates);
    assert.deepEqual(second, {
      startsAt: "2026-12-25T00:00:00.000Z",
      label: "Christmas Eve",
      isOverride: true,
    });

    const third = getNextService(new Date("2027-03-26T15:00:00Z"), dates);
    assert.deepEqual(third, {
      startsAt: "2027-03-26T23:00:00.000Z",
      label: "Good Friday",
      isOverride: true,
    });
  });

  it("advances through multiple times on the same off-Sunday date (e.g. 14:30, 16:15, 18:00)", () => {
    const dates = [
      {
        date: "12-24",
        times: ["14:30", "16:15", "18:00"],
        label: "Christmas Eve",
      },
    ];

    assert.deepEqual(
      getNextService(new Date("2026-12-24T18:00:00Z"), dates),
      { startsAt: "2026-12-24T19:30:00.000Z", label: "Christmas Eve", isOverride: true }
    );

    assert.deepEqual(
      getNextService(new Date("2026-12-24T20:00:00Z"), dates),
      { startsAt: "2026-12-24T21:15:00.000Z", label: "Christmas Eve", isOverride: true }
    );

    assert.deepEqual(
      getNextService(new Date("2026-12-24T21:30:00Z"), dates),
      { startsAt: "2026-12-24T23:00:00.000Z", label: "Christmas Eve", isOverride: true }
    );
  });

  it("overrides default Sunday 9:00 & 11:00 AM times when a Sunday has custom times", () => {
    const dates = [
      {
        date: "2026-12-06",
        times: ["08:00", "09:30"],
        label: "Special Sunday Schedule",
      },
    ];

    // 7:30 AM EST on Sun Dec 6 -> 8:00 AM EST (13:00Z)
    assert.deepEqual(
      getNextService(new Date("2026-12-06T12:30:00Z"), dates),
      {
        startsAt: "2026-12-06T13:00:00.000Z",
        label: "Special Sunday Schedule",
        isOverride: true,
      }
    );

    // 8:30 AM EST on Sun Dec 6 -> 9:30 AM EST (14:30Z)
    assert.deepEqual(
      getNextService(new Date("2026-12-06T13:30:00Z"), dates),
      {
        startsAt: "2026-12-06T14:30:00.000Z",
        label: "Special Sunday Schedule",
        isOverride: true,
      }
    );

    // 9:45 AM EST on Sun Dec 6 -> skips 11:00 AM, jumps to next Sunday Dec 13 9:00 AM EST
    assert.deepEqual(
      getNextService(new Date("2026-12-06T14:45:00Z"), dates),
      {
        startsAt: "2026-12-13T14:00:00.000Z",
        label: null,
        isOverride: false,
      }
    );
  });

  it("rolls past a recurring MM-DD entry to the next Sunday after the last time passes", () => {
    const nextService = getNextService(new Date("2026-12-25T01:00:00Z"), [
      { date: "12-24", times: ["17:00"], label: "Christmas Eve" },
    ]);
    assert.deepEqual(nextService, {
      startsAt: "2026-12-27T14:00:00.000Z",
      label: null,
      isOverride: false,
    });
  });
});

describe("pickLatestCompleted", () => {
  it("excludes private broadcasts and broadcasts shorter than 10 minutes", () => {
    const items = [
      makeBroadcast({ id: "private-long", privacyStatus: "private" }),
      makeBroadcast({
        id: "short-test",
        privacyStatus: "unlisted",
        startTime: "2026-12-12T15:00:00Z",
        endTime: "2026-12-12T15:05:00Z", // 5 min
      }),
      makeBroadcast({
        id: "missing-end",
        privacyStatus: "unlisted",
        startTime: "2026-12-12T15:00:00Z",
        endTime: "",
      }),
      makeBroadcast({
        id: "valid-old",
        privacyStatus: "unlisted",
        startTime: "2026-11-29T14:00:00Z",
        endTime: "2026-11-29T15:10:00Z",
      }),
      makeBroadcast({
        id: "valid-newest",
        title: "Dec 6 Service",
        privacyStatus: "unlisted",
        startTime: "2026-12-06T14:00:00Z",
        endTime: "2026-12-06T15:15:00Z",
      }),
    ];

    const picked = pickLatestCompleted(items);
    assert.equal(picked?.videoId, "valid-newest");
    assert.equal(picked?.title, "Dec 6 Service");
  });

  it("returns null when no completed broadcast qualifies", () => {
    assert.equal(pickLatestCompleted([]), null);
  });
});

describe("worker.fetch", () => {
  let originalFetch;
  let originalCaches;
  let cacheStore;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    originalCaches = globalThis.caches;
    cacheStore = new Map();

    globalThis.caches = {
      default: {
        async match(req) {
          return cacheStore.get(req.url) || undefined;
        },
        async put(req, res) {
          cacheStore.set(req.url, res);
        },
      },
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.caches = originalCaches;
  });

  it("handles OPTIONS preflight and rejects non-GET requests", async () => {
    const optRes = await worker.fetch(
      new Request("https://example.workers.dev/", { method: "OPTIONS" }),
      ENV,
      createMockCtx()
    );
    assert.equal(optRes.status, 204);

    const postRes = await worker.fetch(
      new Request("https://example.workers.dev/", { method: "POST" }),
      ENV,
      createMockCtx()
    );
    assert.equal(postRes.status, 405);
  });

  it("returns active unlisted broadcast and skips private active broadcasts", async () => {
    globalThis.fetch = async (url) => {
      if (String(url).includes("oauth2.googleapis.com/token")) {
        return Response.json({ access_token: "tok-1", expires_in: 3600 });
      }
      if (String(url).includes("broadcastStatus=active")) {
        return Response.json({
          items: [
            makeBroadcast({ id: "priv-1", privacyStatus: "private" }),
            makeBroadcast({
              id: "live-1",
              title: "Sunday Live",
              privacyStatus: "unlisted",
            }),
          ],
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const ctx = createMockCtx();
    const res = await worker.fetch(
      new Request("https://example.workers.dev/"),
      ENV,
      ctx
    );
    await ctx.flush();

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.live, true);
    assert.equal(body.videoId, "live-1");
    assert.equal(body.privacyStatus, "unlisted");
    assert.equal(body.startedAt, "2026-12-06T14:00:00Z");
    assert.equal(body.fallback, null);
    const expected = getPollSettings();
    assert.equal(body.cacheTtlSeconds, expected.ttlSeconds);
    assert.equal(body.pollMode, expected.pollMode);
    assert.equal(body.version, WORKER_VERSION);
    assert.equal(
      res.headers.get("Cache-Control"),
      `public, max-age=${body.cacheTtlSeconds}, s-maxage=${body.cacheTtlSeconds}`
    );
  });

  it("retries once after refreshing token on 401 and falls back to completed stream", async () => {
    let tokenCalls = 0;
    let activeCalls = 0;

    globalThis.fetch = async (url) => {
      if (String(url).includes("oauth2.googleapis.com/token")) {
        tokenCalls++;
        return Response.json({
          access_token: `tok-${tokenCalls}`,
          expires_in: 3600,
        });
      }
      if (String(url).includes("broadcastStatus=active")) {
        activeCalls++;
        if (activeCalls === 1) {
          return new Response("Unauthorized", { status: 401 });
        }
        return Response.json({ items: [] });
      }
      if (String(url).includes("broadcastStatus=completed")) {
        return Response.json({
          items: [makeBroadcast({ id: "replay-1", privacyStatus: "unlisted" })],
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const ctx = createMockCtx();
    const res = await worker.fetch(
      new Request("https://example.workers.dev/"),
      ENV,
      ctx
    );
    await ctx.flush();

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.live, false);
    assert.equal(body.fallback?.videoId, "replay-1");
    assert.equal(activeCalls, 2);
    assert.ok(tokenCalls >= 1);
  });

  it("coalesces concurrent cache-miss requests into a single YouTube API check", async () => {
    let activeCalls = 0;

    globalThis.fetch = async (url) => {
      if (String(url).includes("oauth2.googleapis.com/token")) {
        return Response.json({ access_token: "tok-coalesce", expires_in: 3600 });
      }
      if (String(url).includes("broadcastStatus=active")) {
        activeCalls++;
        await new Promise((r) => setTimeout(r, 25));
        return Response.json({
          items: [makeBroadcast({ id: "live-shared", privacyStatus: "unlisted" })],
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const ctx = createMockCtx();
    const responses = await Promise.all([
      worker.fetch(new Request("https://example.workers.dev/"), ENV, ctx),
      worker.fetch(new Request("https://example.workers.dev/"), ENV, ctx),
      worker.fetch(new Request("https://example.workers.dev/"), ENV, ctx),
    ]);
    await ctx.flush();

    assert.equal(activeCalls, 1);
    for (const res of responses) {
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.videoId, "live-shared");
    }
  });

  it("enforces ALLOWED_ORIGINS with wildcard Framer canvas support across cache hits", async () => {
    globalThis.fetch = async (url) => {
      if (String(url).includes("oauth2.googleapis.com/token")) {
        return Response.json({ access_token: "tok-cors", expires_in: 3600 });
      }
      if (String(url).includes("broadcastStatus=active")) {
        return Response.json({ items: [] });
      }
      if (String(url).includes("broadcastStatus=completed")) {
        return Response.json({ items: [] });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const corsEnv = {
      ...ENV,
      ALLOWED_ORIGINS:
        "https://lovechurch.co,https://www.lovechurch.co,https://*.framercanvas.com",
    };

    const ctx = createMockCtx();

    // Exact allowed origin (populates cache)
    const allowedRes = await worker.fetch(
      new Request("https://example.workers.dev/", {
        headers: { Origin: "https://lovechurch.co" },
      }),
      corsEnv,
      ctx
    );
    await ctx.flush();
    assert.equal(
      allowedRes.headers.get("Access-Control-Allow-Origin"),
      "https://lovechurch.co"
    );

    // Wildcard Framer canvas origin (cache hit)
    const canvasRes = await worker.fetch(
      new Request("https://example.workers.dev/", {
        headers: { Origin: "https://project-abc.framercanvas.com" },
      }),
      corsEnv,
      ctx
    );
    assert.equal(
      canvasRes.headers.get("Access-Control-Allow-Origin"),
      "https://project-abc.framercanvas.com"
    );

    // Disallowed lookalike & third-party origins (cache hit must not leak previous ACAO)
    const lookalikeRes = await worker.fetch(
      new Request("https://example.workers.dev/", {
        headers: { Origin: "https://evil-framercanvas.com" },
      }),
      corsEnv,
      ctx
    );
    assert.equal(lookalikeRes.headers.get("Access-Control-Allow-Origin"), null);

    const otherRes = await worker.fetch(
      new Request("https://example.workers.dev/", {
        headers: { Origin: "https://example.com" },
      }),
      corsEnv,
      ctx
    );
    assert.equal(otherRes.headers.get("Access-Control-Allow-Origin"), null);
  });
});
