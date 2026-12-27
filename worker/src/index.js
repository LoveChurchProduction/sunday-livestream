/**
 * Cloudflare Worker: YouTube Unlisted Livestream Status Endpoint
 *
 * Queries YouTube Data API v3 `liveBroadcasts.list` (broadcastStatus=active)
 * using an OAuth 2.0 refresh token scoped to `youtube.readonly`, and caches
 * the response at Cloudflare's edge on a time-based TTL schedule (with
 * special-date overrides in `fast-poll-dates.js`).
 */

import pkg from "../package.json" with { type: "json" };
import { FAST_POLL_DATES } from "./fast-poll-dates.js";

const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const ACTIVE_BROADCASTS_ENDPOINT =
  "https://www.googleapis.com/youtube/v3/liveBroadcasts?part=id,snippet,status&broadcastStatus=active";
const COMPLETED_BROADCASTS_ENDPOINT =
  "https://www.googleapis.com/youtube/v3/liveBroadcasts?part=id,snippet,status&broadcastStatus=completed&maxResults=10";

const SUNDAY_SERVICE_CACHE_TTL_SECONDS = 15; // Sun 6:00 AM - 1:00 PM ET
const SUNDAY_OFFPEAK_CACHE_TTL_SECONDS = 60; // Rest of Sunday
const WEEKDAY_CACHE_TTL_SECONDS = 300; // Mon - Sat (5 minutes)
const ERROR_CACHE_TTL_SECONDS = 15;
const MIN_REPLAY_DURATION_MS = 10 * 60 * 1000; // Ignore test streams shorter than 10 minutes
const ET_TIMEZONE = "America/New_York";

function extractDateString(entry) {
  if (typeof entry === "string") return entry.trim();
  if (entry && typeof entry === "object" && typeof entry.date === "string") {
    return entry.date.trim();
  }
  return "";
}

export function normalizeFastPollDates(dates = FAST_POLL_DATES) {
  return new Set(
    [...dates]
      .map(extractDateString)
      .filter((s) => /^\d{2}-\d{2}$/.test(s) || /^\d{4}-\d{2}-\d{2}$/.test(s))
  );
}

function getZonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  return map;
}

function easternWallTimeToUtcMs(year, month, day, hour, minute) {
  let utcMs = Date.UTC(year, month - 1, day, hour + 5, minute, 0);
  const actual = getZonedParts(new Date(utcMs), ET_TIMEZONE);
  const actualHour = Number(actual.hour) % 24;
  const actualMinute = Number(actual.minute);
  utcMs -= ((actualHour - hour) * 60 + (actualMinute - minute)) * 60_000;
  return utcMs;
}

const DEFAULT_SUNDAY_TIMES = [
  { hour: 9, minute: 0 },
  { hour: 11, minute: 0 },
];

function parseTimeEntries(times) {
  const parsed = [];
  for (const rawTime of times) {
    const match = String(rawTime).trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) continue;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour > 23 || minute > 59) continue;
    parsed.push({ hour, minute });
  }
  return parsed;
}

export function getNextService(
  now = new Date(),
  fastPollDates = FAST_POLL_DATES
) {
  const nowMs = now.getTime();
  const nowEt = getZonedParts(now, ET_TIMEZONE);
  const baseYear = Number(nowEt.year);
  const baseMonth = Number(nowEt.month);
  const baseDay = Number(nowEt.day);

  // Index override entries that specify explicit service times
  const overridesByDate = new Map();
  for (const entry of fastPollDates) {
    if (!entry || typeof entry !== "object" || !Array.isArray(entry.times)) {
      continue;
    }
    const dateStr = extractDateString(entry);
    if (!/^\d{2}-\d{2}$/.test(dateStr) && !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      continue;
    }
    const times = parseTimeEntries(entry.times);
    if (times.length === 0) continue;

    const label =
      typeof entry.label === "string" && entry.label.trim()
        ? entry.label.trim()
        : null;
    overridesByDate.set(dateStr, { times, label });
  }

  let earliest = null;
  const consider = (ms, label, isOverride) => {
    if (ms > nowMs && (!earliest || ms < earliest.ms)) {
      earliest = { ms, label, isOverride };
    }
  };

  // Scan the next 14 days (covers at least 2 Sundays + any near-term overrides)
  for (let dayOffset = 0; dayOffset <= 14; dayOffset++) {
    const ref = new Date(Date.UTC(baseYear, baseMonth - 1, baseDay + dayOffset));
    const y = ref.getUTCFullYear();
    const m = ref.getUTCMonth() + 1;
    const d = ref.getUTCDate();
    const mm = String(m).padStart(2, "0");
    const dd = String(d).padStart(2, "0");
    const isoDate = `${y}-${mm}-${dd}`;
    const monthDay = `${mm}-${dd}`;

    const override =
      overridesByDate.get(isoDate) || overridesByDate.get(monthDay) || null;

    if (override) {
      // Override replaces default Sunday 9:00 / 11:00 AM times on that date
      for (const { hour, minute } of override.times) {
        consider(
          easternWallTimeToUtcMs(y, m, d, hour, minute),
          override.label,
          true
        );
      }
      continue;
    }

    if (ref.getUTCDay() === 0) {
      for (const { hour, minute } of DEFAULT_SUNDAY_TIMES) {
        consider(easternWallTimeToUtcMs(y, m, d, hour, minute), null, false);
      }
    }
  }

  return earliest
    ? {
        startsAt: new Date(earliest.ms).toISOString(),
        label: earliest.label,
        isOverride: earliest.isOverride,
      }
    : null;
}

export function getPollSettings(
  now = new Date(),
  fastPollDates = FAST_POLL_DATES
) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: ET_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const map = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }

  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  const minutesSinceMidnight = hour * 60 + minute;

  const monthDay = `${map.month}-${map.day}`;
  const isoDate = `${map.year}-${monthDay}`;
  const overrideDates = normalizeFastPollDates(fastPollDates);

  // Override dates (e.g. Christmas Eve) use 15s from 6:00 AM - 11:00 PM ET
  // and 60s overnight to stay safely within the 10k/day YouTube API quota.
  if (overrideDates.has(isoDate) || overrideDates.has(monthDay)) {
    if (minutesSinceMidnight >= 360 && minutesSinceMidnight < 1380) {
      return {
        ttlSeconds: SUNDAY_SERVICE_CACHE_TTL_SECONDS,
        pollMode: "override-fast",
      };
    }
    return {
      ttlSeconds: SUNDAY_OFFPEAK_CACHE_TTL_SECONDS,
      pollMode: "override-offpeak",
    };
  }

  if (map.weekday !== "Sun") {
    return {
      ttlSeconds: WEEKDAY_CACHE_TTL_SECONDS,
      pollMode: "weekday",
    };
  }

  // 6:00 AM (360) to 1:00 PM (780) Eastern Time
  if (minutesSinceMidnight >= 360 && minutesSinceMidnight < 780) {
    return {
      ttlSeconds: SUNDAY_SERVICE_CACHE_TTL_SECONDS,
      pollMode: "sunday-service",
    };
  }

  return {
    ttlSeconds: SUNDAY_OFFPEAK_CACHE_TTL_SECONDS,
    pollMode: "sunday-offpeak",
  };
}

export function getCacheTtlSeconds(
  now = new Date(),
  fastPollDates = FAST_POLL_DATES
) {
  return getPollSettings(now, fastPollDates).ttlSeconds;
}

// In-memory access token & in-flight request coalescing per Worker isolate
let cachedAccessToken = null;
let cachedAccessTokenExpiresAt = 0;
let inFlightCheck = null;

function isOriginAllowed(origin, allowedPatterns) {
  if (!origin) return false;
  if (allowedPatterns.includes("*")) return true;

  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return false;
  }

  for (const pattern of allowedPatterns) {
    if (pattern === origin) return true;

    const wildcardMatch = pattern.match(/^(https?:)\/\/\*\.(.+)$/i);
    if (!wildcardMatch) continue;

    const [, scheme, suffix] = wildcardMatch;
    if (
      parsedOrigin.protocol.toLowerCase() === scheme.toLowerCase() &&
      parsedOrigin.hostname.toLowerCase().endsWith(`.${suffix.toLowerCase()}`)
    ) {
      return true;
    }
  }

  return false;
}

function getCorsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "*")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const headers = {
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };

  if (allowed.includes("*")) {
    headers["Access-Control-Allow-Origin"] = "*";
  } else if (isOriginAllowed(origin, allowed)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }

  return headers;
}

function jsonResponse(body, status, ttlSeconds, corsHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}`,
      ...corsHeaders,
    },
  });
}

async function getAccessToken(env) {
  const now = Date.now();
  // Reuse token if it has > 2 minutes left before expiry
  if (cachedAccessToken && now < cachedAccessTokenExpiresAt - 120_000) {
    return cachedAccessToken;
  }

  const params = new URLSearchParams({
    client_id: env.YOUTUBE_CLIENT_ID,
    client_secret: env.YOUTUBE_CLIENT_SECRET,
    refresh_token: env.YOUTUBE_REFRESH_TOKEN,
    grant_type: "refresh_token",
  });

  const res = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`OAuth token refresh failed (${res.status}): ${text}`);
  }

  const data = await res.json();
  cachedAccessToken = data.access_token;
  cachedAccessTokenExpiresAt = now + (data.expires_in || 3600) * 1000;
  return cachedAccessToken;
}

async function fetchBroadcasts(env, endpoint) {
  const accessToken = await getAccessToken(env);

  const res = await fetch(endpoint, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });

  // If token was unexpectedly revoked/expired, clear cache once and retry
  if (res.status === 401) {
    cachedAccessToken = null;
    cachedAccessTokenExpiresAt = 0;
    const retryToken = await getAccessToken(env);
    const retryRes = await fetch(endpoint, {
      headers: {
        Authorization: `Bearer ${retryToken}`,
        Accept: "application/json",
      },
    });
    if (!retryRes.ok) {
      throw new Error(`YouTube API failed after retry (${retryRes.status})`);
    }
    return retryRes.json();
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`YouTube API failed (${res.status}): ${text}`);
  }

  return res.json();
}

export function pickLatestCompleted(items) {
  const eligible = items.filter((item) => {
    if (item?.status?.privacyStatus === "private") return false;

    const start = Date.parse(item.snippet?.actualStartTime || "");
    const end = Date.parse(item.snippet?.actualEndTime || "");
    if (Number.isNaN(start) || Number.isNaN(end)) return false;

    return end - start >= MIN_REPLAY_DURATION_MS;
  });
  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    const timeA = Date.parse(
      a.snippet?.actualEndTime ||
        a.snippet?.actualStartTime ||
        a.snippet?.publishedAt ||
        0
    );
    const timeB = Date.parse(
      b.snippet?.actualEndTime ||
        b.snippet?.actualStartTime ||
        b.snippet?.publishedAt ||
        0
    );
    return timeB - timeA;
  });

  const latest = eligible[0];
  return {
    videoId: latest.id,
    title: latest.snippet?.title || "Previous Livestream",
    endedAt: latest.snippet?.actualEndTime || null,
    privacyStatus: latest.status?.privacyStatus || "unlisted",
  };
}

async function resolveLivestreamPayload(env) {
  const data = await fetchBroadcasts(env, ACTIVE_BROADCASTS_ENDPOINT);
  const items = Array.isArray(data.items) ? data.items : [];

  // Exclude "private" streams so private rehearsals/tests never leak to /sundaylive
  const active = items.find(
    (item) => item?.status?.privacyStatus !== "private"
  );

  let fallback = null;
  if (!active) {
    const completedData = await fetchBroadcasts(
      env,
      COMPLETED_BROADCASTS_ENDPOINT
    );
    const completedItems = Array.isArray(completedData.items)
      ? completedData.items
      : [];
    fallback = pickLatestCompleted(completedItems);
  }

  const nextService = getNextService();

  return active
    ? {
        live: true,
        videoId: active.id,
        title: active.snippet?.title || "Sunday Livestream",
        privacyStatus: active.status?.privacyStatus || "unlisted",
        startedAt: active.snippet?.actualStartTime || null,
        fallback: null,
        nextService,
        checkedAt: new Date().toISOString(),
      }
    : {
        live: false,
        videoId: null,
        title: null,
        privacyStatus: null,
        startedAt: null,
        fallback,
        nextService,
        checkedAt: new Date().toISOString(),
      };
}

export default {
  async fetch(request, env, ctx) {
    const corsHeaders = getCorsHeaders(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== "GET") {
      return jsonResponse({ error: "Method not allowed" }, 405, 0, corsHeaders);
    }

    // Use Cloudflare edge cache keyed by a normalized URL so query params can't bust cache
    const url = new URL(request.url);
    const cacheKey = new Request(`${url.origin}${url.pathname}`, {
      method: "GET",
    });
    const cache = caches.default;

    const cached = await cache.match(cacheKey);
    if (cached) {
      // Re-attach dynamic CORS headers if Origin varies
      const response = new Response(cached.body, cached);
      response.headers.delete("Access-Control-Allow-Origin");
      Object.entries(corsHeaders).forEach(([k, v]) => response.headers.set(k, v));
      return response;
    }

    try {
      const isLeader = !inFlightCheck;
      if (isLeader) {
        inFlightCheck = resolveLivestreamPayload(env).finally(() => {
          inFlightCheck = null;
        });
      }
      const payload = await inFlightCheck;

      const { ttlSeconds: cacheTtlSeconds, pollMode } = getPollSettings();
      const response = jsonResponse(
        { ...payload, cacheTtlSeconds, pollMode, version: pkg.version },
        200,
        cacheTtlSeconds,
        corsHeaders
      );
      if (isLeader) {
        ctx.waitUntil(cache.put(cacheKey, response.clone()));
      }
      return response;
    } catch (err) {
      console.error("Livestream check error:", err);
      return jsonResponse(
        {
          live: false,
          videoId: null,
          error: "Unable to check livestream status",
          cacheTtlSeconds: ERROR_CACHE_TTL_SECONDS,
          pollMode: "error",
          version: pkg.version,
          checkedAt: new Date().toISOString(),
        },
        502,
        ERROR_CACHE_TTL_SECONDS,
        corsHeaders
      );
    }
  },
};
