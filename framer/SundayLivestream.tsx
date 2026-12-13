import * as React from "react"
import { addPropertyControls, ControlType } from "framer"

interface FallbackStream {
    videoId: string
    title?: string | null
    endedAt?: string | null
}

interface StreamStatus {
    live: boolean
    videoId: string | null
    title?: string | null
    fallback?: FallbackStream | null
    checkedAt?: string
}

interface Props {
    endpointUrl: string
    pollIntervalSeconds: number
    autoplayWhenLive: boolean
    showPreviousWhenOffline: boolean
    replayBadgeText: string
    offlineTitle: string
    offlineSubtitle: string
    backgroundColor: string
    textColor: string
    accentColor: string
    borderRadius: number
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
        offlineTitle,
        offlineSubtitle,
        backgroundColor,
        textColor,
        accentColor,
        borderRadius,
    } = props

    const [status, setStatus] = React.useState<StreamStatus | null>(null)
    const [loading, setLoading] = React.useState<boolean>(true)
    const [checking, setChecking] = React.useState<boolean>(false)

    const fetchStatus = React.useCallback(async () => {
        if (!endpointUrl || !endpointUrl.startsWith("http")) {
            setLoading(false)
            return
        }

        try {
            setChecking(true)
            const res = await fetch(endpointUrl, {
                method: "GET",
                cache: "no-store",
            })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const data: StreamStatus = await res.json()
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
        } catch {
            setStatus((prev) => prev ?? { live: false, videoId: null })
        } finally {
            setLoading(false)
            setChecking(false)
        }
    }, [endpointUrl])

    React.useEffect(() => {
        fetchStatus()

        const intervalMs = Math.max(15, pollIntervalSeconds) * 1000
        const timer = setInterval(fetchStatus, intervalMs)
        return () => clearInterval(timer)
    }, [fetchStatus, pollIntervalSeconds])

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
    }

    if (loading) {
        return (
            <div style={containerStyle}>
                <div style={{ textAlign: "center", opacity: 0.75, fontSize: 15 }}>
                    Checking livestream status...
                </div>
            </div>
        )
    }

    if (status?.live && status.videoId) {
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
            <div style={containerStyle}>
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
            </div>
        )
    }

    if (showPreviousWhenOffline && status?.fallback?.videoId) {
        const replayParams = new URLSearchParams({
            rel: "0",
            modestbranding: "1",
            playsinline: "1",
        })
        const replayUrl = `https://www.youtube.com/embed/${encodeURIComponent(
            status.fallback.videoId
        )}?${replayParams.toString()}`

        return (
            <div style={containerStyle}>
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
            </div>
        )
    }

    return (
        <div style={containerStyle}>
            <div
                style={{
                    padding: "24px 32px",
                    textAlign: "center",
                    maxWidth: 520,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 12,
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
        defaultValue: 60,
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
})
