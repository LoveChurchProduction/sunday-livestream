import * as React from "react"
import { addPropertyControls, ControlType } from "framer"

interface FallbackStream {
    videoId: string
    title?: string | null
    endedAt?: string | null
}

interface NextServiceInfo {
    startsAt: string
    label?: string | null
    isOverride?: boolean
}

interface StreamStatus {
    live: boolean
    videoId: string | null
    title?: string | null
    startedAt?: string | null
    fallback?: FallbackStream | null
    nextService?: NextServiceInfo | null
    checkedAt?: string
    cacheTtlSeconds?: number
    pollMode?: string
    version?: string
}

type PreviewState = "auto" | "live" | "fallback" | "offline"
type ComponentStatus = "loading" | "live" | "fallback" | "offline" | "error"

interface ResponsiveImageValue {
    src?: string
    srcSet?: string
    alt?: string
    positionX?: string
    positionY?: string
}

interface Props {
    endpointUrl: string
    pollIntervalSeconds: number
    autoplayWhenLive: boolean
    showPreviousWhenOffline: boolean
    replayBadgeText: string
    showCountdown: boolean
    serviceTimesLabel: string
    offlineTitle: string
    offlineSubtitle: string
    offlineImage?: ResponsiveImageValue
    backgroundColor: string
    textColor: string
    accentColor: string
    borderRadius: number
    showDebugInfo?: boolean
    previewState?: PreviewState
}

const SERVICE_HOURS_ET = [9, 11] // 9:00 AM and 11:00 AM America/New_York
const ET_TIMEZONE = "America/New_York"
const COMPONENT_VERSION = "0.7.0"
const PLACEHOLDER_WORKER_URL_HOST = "your-subdomain.workers.dev"
const FETCH_TIMEOUT_MS = 10_000

function getZonedParts(date: Date, timeZone: string) {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
    }).formatToParts(date)

    const map: Record<string, string> = {}
    for (const p of parts) {
        if (p.type !== "literal") map[p.type] = p.value
    }

    return {
        year: Number(map.year),
        month: Number(map.month),
        day: Number(map.day),
        weekday: map.weekday,
        hour: Number(map.hour) % 24,
        minute: Number(map.minute),
        second: Number(map.second),
    }
}

function easternWallTimeToUtcMs(
    year: number,
    month: number,
    day: number,
    hour: number,
    minute: number
): number {
    // Start with EST (UTC-5) estimate, then adjust for EDT/EST via Intl
    let utcMs = Date.UTC(year, month - 1, day, hour + 5, minute, 0)
    const actual = getZonedParts(new Date(utcMs), ET_TIMEZONE)
    const diffMinutes =
        (actual.hour - hour) * 60 + (actual.minute - minute)
    utcMs -= diffMinutes * 60_000
    return utcMs
}

function getNextSundayServiceMs(nowMs: number): number {
    const weekdayIndex: Record<string, number> = {
        Sun: 0,
        Mon: 1,
        Tue: 2,
        Wed: 3,
        Thu: 4,
        Fri: 5,
        Sat: 6,
    }

    const nowEt = getZonedParts(new Date(nowMs), ET_TIMEZONE)
    const todayIdx = weekdayIndex[nowEt.weekday] ?? 0
    const daysUntilSunday = (7 - todayIdx) % 7

    // Check this Sunday (today if Sunday) and next Sunday (+7 days)
    for (const dayOffset of [daysUntilSunday, daysUntilSunday + 7]) {
        const ref = new Date(
            Date.UTC(nowEt.year, nowEt.month - 1, nowEt.day + dayOffset)
        )
        const y = ref.getUTCFullYear()
        const m = ref.getUTCMonth() + 1
        const d = ref.getUTCDate()

        for (const hour of SERVICE_HOURS_ET) {
            const candidateMs = easternWallTimeToUtcMs(y, m, d, hour, 0)
            if (candidateMs > nowMs) return candidateMs
        }
    }

    return nowMs + 7 * 24 * 60 * 60 * 1000
}

function formatCheckedAtEt(iso?: string): string {
    if (!iso) return "never"
    const ms = Date.parse(iso)
    if (Number.isNaN(ms)) return iso
    return new Intl.DateTimeFormat("en-US", {
        timeZone: ET_TIMEZONE,
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
        timeZoneName: "short",
    }).format(new Date(ms))
}

function formatSpecialServiceLabel(
    startsAtMs: number,
    label?: string | null
): string {
    const formattedDate = new Intl.DateTimeFormat("en-US", {
        timeZone: ET_TIMEZONE,
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
    }).format(new Date(startsAtMs))

    return label ? `${label} • ${formattedDate}` : formattedDate
}

function getNextServiceInfo(
    nowMs: number,
    workerNextService: NextServiceInfo | null | undefined,
    defaultLabel: string
): { targetMs: number; label: string } {
    const workerMs = workerNextService?.startsAt
        ? Date.parse(workerNextService.startsAt)
        : Number.NaN

    if (!Number.isNaN(workerMs) && workerMs > nowMs) {
        return {
            targetMs: workerMs,
            label: workerNextService?.isOverride
                ? formatSpecialServiceLabel(workerMs, workerNextService.label)
                : defaultLabel,
        }
    }

    return {
        targetMs: getNextSundayServiceMs(nowMs),
        label: defaultLabel,
    }
}

function formatCountdown(msRemaining: number): string {
    const totalSeconds = Math.max(0, Math.floor(msRemaining / 1000))
    const days = Math.floor(totalSeconds / 86400)
    const hours = Math.floor((totalSeconds % 86400) / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const seconds = totalSeconds % 60

    const pad = (n: number) => String(n).padStart(2, "0")
    if (days > 0) return `${days}d ${hours}h ${pad(minutes)}m ${pad(seconds)}s`
    if (hours > 0) return `${hours}h ${pad(minutes)}m ${pad(seconds)}s`
    return `${minutes}m ${pad(seconds)}s`
}

/**
 * Framer Code Component: Sunday Livestream Player
 *
 * Polls the Cloudflare Worker endpoint and automatically switches between
 * the active YouTube livestream embed and a clean offline state.
 */
export default function SundayLivestream(props: Props) {
    const {
        endpointUrl,
        pollIntervalSeconds,
        autoplayWhenLive,
        showPreviousWhenOffline,
        replayBadgeText,
        showCountdown,
        serviceTimesLabel,
        offlineTitle,
        offlineSubtitle,
        offlineImage,
        backgroundColor,
        textColor,
        accentColor,
        borderRadius,
        showDebugInfo = false,
        previewState = "auto",
    } = props

    const [status, setStatus] = React.useState<StreamStatus | null>(null)
    const [lastMeta, setLastMeta] = React.useState<{
        checkedAt?: string
        cacheTtlSeconds?: number
        pollMode?: string
        version?: string
    } | null>(null)
    const [lastError, setLastError] = React.useState<string | null>(null)
    const [loading, setLoading] = React.useState<boolean>(true)
    const [checking, setChecking] = React.useState<boolean>(false)
    const [offlineImageError, setOfflineImageError] =
        React.useState<boolean>(false)
    const [nowMs, setNowMs] = React.useState<number>(() => Date.now())

    const offlineImageSrc = (offlineImage?.src || "").trim()
    const offlineImageSrcSet = offlineImage?.srcSet || undefined
    const offlineImageObjectPosition =
        offlineImage?.positionX || offlineImage?.positionY
            ? `${offlineImage.positionX || "50%"} ${offlineImage.positionY || "50%"}`
            : "center"
    const isValidOfflineImageUrl = /^https?:\/\//i.test(offlineImageSrc)
    const showOfflineImage = isValidOfflineImageUrl && !offlineImageError

    React.useEffect(() => {
        setOfflineImageError(false)
    }, [offlineImageSrc])

    const normalizedEndpointUrl = (endpointUrl || "").trim()
    const isPlaceholderUrl = normalizedEndpointUrl.includes(
        PLACEHOLDER_WORKER_URL_HOST
    )
    const isUnconfiguredUrl =
        !normalizedEndpointUrl ||
        !normalizedEndpointUrl.startsWith("http") ||
        isPlaceholderUrl

    const fetchStatus = React.useCallback(async () => {
        if (isUnconfiguredUrl) {
            const msg = isPlaceholderUrl
                ? "Worker URL is still set to the placeholder"
                : "Invalid or missing Worker URL"
            setLastError(msg)
            console.warn(
                `SundayLivestream v${COMPONENT_VERSION}: ${msg}. Set the Worker URL property in Framer.`
            )
            setLoading(false)
            return
        }

        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)

        try {
            setChecking(true)
            const res = await fetch(normalizedEndpointUrl, {
                method: "GET",
                cache: "no-store",
                signal: controller.signal,
            })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const data: StreamStatus = await res.json()
            setLastError(null)
            setLastMeta({
                checkedAt: data.checkedAt,
                cacheTtlSeconds: data.cacheTtlSeconds,
                pollMode: data.pollMode,
                version: data.version,
            })
            setStatus((prev) => {
                // Avoid unnecessary iframe reloads if active/fallback video hasn't changed
                if (
                    prev &&
                    prev.live === data.live &&
                    prev.videoId === data.videoId &&
                    prev.fallback?.videoId === data.fallback?.videoId
                ) {
                    return prev
                }
                return data
            })
        } catch (err) {
            const isTimeout =
                err instanceof DOMException && err.name === "AbortError"
            const message = isTimeout
                ? `Request timed out after ${FETCH_TIMEOUT_MS / 1000}s`
                : err instanceof Error
                  ? err.message
                  : String(err)
            setLastError(message)
            console.error(
                `SundayLivestream v${COMPONENT_VERSION}: failed to fetch status`,
                isTimeout ? message : err
            )
            setStatus((prev) => prev ?? { live: false, videoId: null })
        } finally {
            clearTimeout(timeoutId)
            setLoading(false)
            setChecking(false)
        }
    }, [normalizedEndpointUrl, isUnconfiguredUrl, isPlaceholderUrl])

    React.useEffect(() => {
        const intervalMs = Math.max(15, pollIntervalSeconds) * 1000
        let timer: ReturnType<typeof setInterval> | null = null

        const startPolling = () => {
            if (timer !== null) return
            timer = setInterval(fetchStatus, intervalMs)
        }

        const stopPolling = () => {
            if (timer === null) return
            clearInterval(timer)
            timer = null
        }

        fetchStatus()
        if (
            typeof document === "undefined" ||
            document.visibilityState === "visible"
        ) {
            startPolling()
        }

        const handleVisibilityChange = () => {
            if (document.visibilityState === "hidden") {
                stopPolling()
            } else {
                fetchStatus()
                startPolling()
            }
        }

        if (typeof document !== "undefined") {
            document.addEventListener("visibilitychange", handleVisibilityChange)
        }

        return () => {
            stopPolling()
            if (typeof document !== "undefined") {
                document.removeEventListener(
                    "visibilitychange",
                    handleVisibilityChange
                )
            }
        }
    }, [fetchStatus, pollIntervalSeconds])

    const isPreview = previewState !== "auto"
    const effectiveState: ComponentStatus = isPreview
        ? previewState
        : isUnconfiguredUrl
          ? "error"
          : loading
            ? "loading"
            : status?.live && status.videoId
              ? "live"
              : showPreviousWhenOffline && status?.fallback?.videoId
                ? "fallback"
                : lastError
                  ? "error"
                  : "offline"

    const showingOfflineCard =
        effectiveState === "offline" ||
        (effectiveState === "error" && !isUnconfiguredUrl)

    React.useEffect(() => {
        if (!showCountdown || !showingOfflineCard) return
        setNowMs(Date.now())
        const tick = setInterval(() => setNowMs(Date.now()), 1000)
        return () => clearInterval(tick)
    }, [showCountdown, showingOfflineCard])

    const activeVideoId =
        effectiveState === "live"
            ? status?.videoId ?? null
            : effectiveState === "fallback"
              ? status?.fallback?.videoId ?? null
              : null

    const rootDataAttrs = {
        "data-component-version": COMPONENT_VERSION,
        "data-status": effectiveState,
        "data-worker-version": lastMeta?.version || undefined,
        "data-poll-mode": lastMeta?.pollMode || undefined,
        "data-video-id": activeVideoId || undefined,
    }

    const debugOverlay = showDebugInfo ? (
        <div
            style={{
                position: "absolute",
                right: 12,
                bottom: 12,
                zIndex: 10,
                padding: "8px 10px",
                borderRadius: 8,
                backgroundColor: "rgba(17, 24, 39, 0.88)",
                color: "#F9FAFB",
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                fontSize: 11,
                lineHeight: 1.45,
                textAlign: "left",
                pointerEvents: "none",
                backdropFilter: "blur(6px)",
                border: "1px solid rgba(255, 255, 255, 0.14)",
                maxWidth: "calc(100% - 24px)",
            }}
        >
            <div>
                Component: v{COMPONENT_VERSION} | Worker:{" "}
                {lastMeta?.version ? `v${lastMeta.version}` : "—"}
            </div>
            <div>
                State: {effectiveState}
                {isPreview ? " (preview)" : ""} | Video:{" "}
                {activeVideoId || "none"}
            </div>
            <div>
                Poll: {lastMeta?.pollMode || "—"} (
                {lastMeta?.cacheTtlSeconds ?? "—"}s) | Client:{" "}
                {pollIntervalSeconds}s
            </div>
            <div>Checked: {formatCheckedAtEt(lastMeta?.checkedAt)}</div>
            {lastError ? (
                <div style={{ color: "#FCA5A5" }}>Error: {lastError}</div>
            ) : null}
        </div>
    ) : null

    const containerStyle: React.CSSProperties = {
        width: "100%",
        aspectRatio: "16 / 9",
        position: "relative",
        overflow: "hidden",
        borderRadius: `${borderRadius}px`,
        backgroundColor,
        color: textColor,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "Inter, system-ui, -apple-system, sans-serif",
        boxSizing: "border-box",
    }

    const cardContainerStyle: React.CSSProperties = {
        ...containerStyle,
        aspectRatio: "auto",
        height: "auto",
        minHeight: 280,
        overflow: "hidden",
    }

    if (effectiveState === "error" && isUnconfiguredUrl && !isPreview) {
        return (
            <div style={cardContainerStyle} {...rootDataAttrs}>
                <div
                    style={{
                        padding: "clamp(16px, 3.5vw, 32px)",
                        textAlign: "center",
                        maxWidth: 520,
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 10,
                    }}
                >
                    <div
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 8,
                            padding: "6px 12px",
                            borderRadius: 999,
                            backgroundColor: "rgba(239, 68, 68, 0.2)",
                            border: "1px solid rgba(239, 68, 68, 0.5)",
                            color: "#FCA5A5",
                            fontSize: 12,
                            fontWeight: 600,
                            letterSpacing: "0.04em",
                            textTransform: "uppercase",
                        }}
                    >
                        Configuration Required
                    </div>
                    <h2
                        style={{
                            margin: 0,
                            fontSize: "clamp(18px, 2.6vw, 24px)",
                            fontWeight: 700,
                            lineHeight: 1.25,
                        }}
                    >
                        Worker URL Not Configured
                    </h2>
                    <p
                        style={{
                            margin: 0,
                            fontSize: 14,
                            lineHeight: 1.5,
                            opacity: 0.85,
                        }}
                    >
                        {isPlaceholderUrl
                            ? `Replace the placeholder (${PLACEHOLDER_WORKER_URL_HOST}) with your deployed Cloudflare Worker URL in Framer's properties panel.`
                            : "Enter a valid http(s) Cloudflare Worker URL in Framer's properties panel."}
                    </p>
                </div>
                {debugOverlay}
            </div>
        )
    }

    if (effectiveState === "loading") {
        return (
            <div style={containerStyle} {...rootDataAttrs}>
                <div style={{ textAlign: "center", opacity: 0.75, fontSize: 15 }}>
                    Checking livestream status...
                </div>
                {debugOverlay}
            </div>
        )
    }

    if (effectiveState === "live") {
        if (status?.videoId) {
            const params = new URLSearchParams({
                rel: "0",
                modestbranding: "1",
                playsinline: "1",
            })
            if (autoplayWhenLive) {
                params.set("autoplay", "1")
                params.set("mute", "1") // Browsers require mute=1 for reliable autoplay
            }

            const embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(
                status.videoId
            )}?${params.toString()}`

            return (
                <div style={containerStyle} {...rootDataAttrs}>
                    <iframe
                        key={status.videoId}
                        src={embedUrl}
                        title={status.title || "Sunday Livestream"}
                        style={{
                            position: "absolute",
                            inset: 0,
                            width: "100%",
                            height: "100%",
                            border: 0,
                        }}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                    />
                    {debugOverlay}
                </div>
            )
        }

        return (
            <div style={containerStyle} {...rootDataAttrs}>
                <div style={{ textAlign: "center", opacity: 0.85, fontSize: 15 }}>
                    Live Player Preview (no active stream)
                </div>
                {debugOverlay}
            </div>
        )
    }

    if (effectiveState === "fallback") {
        if (status?.fallback?.videoId) {
            const replayParams = new URLSearchParams({
                rel: "0",
                modestbranding: "1",
                playsinline: "1",
            })
            const replayUrl = `https://www.youtube.com/embed/${encodeURIComponent(
                status.fallback.videoId
            )}?${replayParams.toString()}`

            return (
                <div style={containerStyle} {...rootDataAttrs}>
                    <iframe
                        key={status.fallback.videoId}
                        src={replayUrl}
                        title={status.fallback.title || "Previous Livestream"}
                        style={{
                            position: "absolute",
                            inset: 0,
                            width: "100%",
                            height: "100%",
                            border: 0,
                        }}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                    />
                    {replayBadgeText ? (
                        <div
                            style={{
                                position: "absolute",
                                top: 12,
                                left: 12,
                                padding: "6px 12px",
                                borderRadius: 999,
                                backgroundColor: "rgba(17, 24, 39, 0.85)",
                                color: "#F9FAFB",
                                fontSize: 12,
                                fontWeight: 600,
                                letterSpacing: "0.03em",
                                pointerEvents: "none",
                                backdropFilter: "blur(6px)",
                            }}
                        >
                            {replayBadgeText}
                        </div>
                    ) : null}
                    {debugOverlay}
                </div>
            )
        }

        return (
            <div style={containerStyle} {...rootDataAttrs}>
                {replayBadgeText ? (
                    <div
                        style={{
                            position: "absolute",
                            top: 12,
                            left: 12,
                            padding: "6px 12px",
                            borderRadius: 999,
                            backgroundColor: "rgba(17, 24, 39, 0.85)",
                            color: "#F9FAFB",
                            fontSize: 12,
                            fontWeight: 600,
                            letterSpacing: "0.03em",
                            pointerEvents: "none",
                            backdropFilter: "blur(6px)",
                        }}
                    >
                        {replayBadgeText}
                    </div>
                ) : null}
                <div style={{ textAlign: "center", opacity: 0.85, fontSize: 15 }}>
                    Fallback Replay Preview (no completed stream)
                </div>
                {debugOverlay}
            </div>
        )
    }

    const nextService = showCountdown
        ? getNextServiceInfo(nowMs, status?.nextService, serviceTimesLabel)
        : null
    const countdownText = nextService
        ? formatCountdown(nextService.targetMs - nowMs)
        : ""

    return (
        <div style={cardContainerStyle} {...rootDataAttrs}>
            {showOfflineImage ? (
                <>
                    <img
                        src={offlineImageSrc}
                        srcSet={offlineImageSrcSet}
                        alt=""
                        aria-hidden="true"
                        onError={() => setOfflineImageError(true)}
                        style={{
                            position: "absolute",
                            inset: 0,
                            width: "100%",
                            height: "100%",
                            objectFit: "cover",
                            objectPosition: offlineImageObjectPosition,
                            pointerEvents: "none",
                        }}
                    />
                    <div
                        aria-hidden="true"
                        style={{
                            position: "absolute",
                            inset: 0,
                            backgroundColor: "rgba(0, 0, 0, 0.55)",
                            pointerEvents: "none",
                        }}
                    />
                </>
            ) : null}
            <div
                style={{
                    position: "relative",
                    zIndex: 1,
                    padding: "clamp(16px, 3.5vw, 32px)",
                    textAlign: "center",
                    maxWidth: 520,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: "clamp(8px, 1.8vw, 12px)",
                    boxSizing: "border-box",
                }}
            >
                <div
                    style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "6px 12px",
                        borderRadius: 999,
                        backgroundColor: "rgba(255, 255, 255, 0.08)",
                        fontSize: 12,
                        fontWeight: 600,
                        letterSpacing: "0.04em",
                        textTransform: "uppercase",
                    }}
                >
                    <span
                        style={{
                            width: 8,
                            height: 8,
                            borderRadius: "50%",
                            backgroundColor: accentColor,
                        }}
                    />
                    Offline
                </div>

                <h2
                    style={{
                        margin: 0,
                        fontSize: "clamp(20px, 3vw, 28px)",
                        fontWeight: 700,
                        lineHeight: 1.2,
                    }}
                >
                    {offlineTitle}
                </h2>

                {showCountdown ? (
                    <div
                        style={{
                            padding: "10px 18px",
                            borderRadius: 10,
                            backgroundColor: "rgba(255, 255, 255, 0.06)",
                            border: "1px solid rgba(255, 255, 255, 0.12)",
                            display: "flex",
                            flexDirection: "column",
                            gap: 4,
                        }}
                    >
                        <span
                            style={{
                                fontSize: 11,
                                textTransform: "uppercase",
                                letterSpacing: "0.06em",
                                opacity: 0.7,
                            }}
                        >
                            Next Service In
                        </span>
                        <span
                            style={{
                                fontSize: "clamp(18px, 2.6vw, 24px)",
                                fontWeight: 700,
                                fontVariantNumeric: "tabular-nums",
                            }}
                        >
                            {countdownText}
                        </span>
                        {nextService?.label ? (
                            <span style={{ fontSize: 12, opacity: 0.75 }}>
                                {nextService.label}
                            </span>
                        ) : null}
                    </div>
                ) : null}

                <p
                    style={{
                        margin: 0,
                        fontSize: "clamp(14px, 1.8vw, 16px)",
                        lineHeight: 1.5,
                        opacity: 0.8,
                    }}
                >
                    {offlineSubtitle}
                </p>

                <button
                    type="button"
                    onClick={fetchStatus}
                    disabled={checking}
                    style={{
                        marginTop: 8,
                        padding: "10px 18px",
                        borderRadius: 8,
                        border: "none",
                        backgroundColor: accentColor,
                        color: "#FFFFFF",
                        fontSize: 14,
                        fontWeight: 600,
                        cursor: checking ? "wait" : "pointer",
                        opacity: checking ? 0.7 : 1,
                    }}
                >
                    {checking ? "Checking..." : "Check Again"}
                </button>
            </div>
            {debugOverlay}
        </div>
    )
}

addPropertyControls(SundayLivestream, {
    endpointUrl: {
        type: ControlType.String,
        title: "Worker URL",
        defaultValue: "https://sunday-livestream-worker.your-subdomain.workers.dev",
        placeholder: "https://...",
    },
    pollIntervalSeconds: {
        type: ControlType.Number,
        title: "Poll Interval (s)",
        defaultValue: 15,
        min: 15,
        max: 300,
        step: 15,
    },
    autoplayWhenLive: {
        type: ControlType.Boolean,
        title: "Autoplay (Muted)",
        defaultValue: true,
    },
    showPreviousWhenOffline: {
        type: ControlType.Boolean,
        title: "Fallback Replay",
        defaultValue: true,
    },
    replayBadgeText: {
        type: ControlType.String,
        title: "Replay Badge",
        defaultValue: "Last Livestream Replay",
        hidden: (props) => !props.showPreviousWhenOffline,
    },
    showCountdown: {
        type: ControlType.Boolean,
        title: "Sunday Countdown",
        defaultValue: true,
    },
    serviceTimesLabel: {
        type: ControlType.String,
        title: "Service Times",
        defaultValue: "Sundays at 9:00 AM & 11:00 AM ET",
        hidden: (props) => !props.showCountdown,
    },
    offlineTitle: {
        type: ControlType.String,
        title: "Offline Title",
        defaultValue: "Livestream Starts Soon",
    },
    offlineSubtitle: {
        type: ControlType.String,
        title: "Offline Subtitle",
        defaultValue:
            "Join us live every Sunday! The stream will appear here automatically 5 minutes before service.",
    },
    offlineImage: {
        type: ControlType.ResponsiveImage,
        title: "Offline Image",
    },
    backgroundColor: {
        type: ControlType.Color,
        title: "Background",
        defaultValue: "#111827",
    },
    textColor: {
        type: ControlType.Color,
        title: "Text Color",
        defaultValue: "#F9FAFB",
    },
    accentColor: {
        type: ControlType.Color,
        title: "Accent Color",
        defaultValue: "#EF4444",
    },
    borderRadius: {
        type: ControlType.Number,
        title: "Radius",
        defaultValue: 16,
        min: 0,
        max: 48,
        step: 2,
    },
    previewState: {
        type: ControlType.Enum,
        title: "Preview State",
        options: ["auto", "live", "fallback", "offline"],
        optionTitles: ["Auto (Live)", "Live", "Fallback Replay", "Offline"],
        defaultValue: "auto",
    },
    showDebugInfo: {
        type: ControlType.Boolean,
        title: "Debug Overlay",
        defaultValue: false,
    },
})
