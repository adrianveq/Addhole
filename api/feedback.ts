interface FeedbackBody {
  email?: unknown
  message?: unknown
  report?: unknown
  _honey?: unknown
}

interface VercelReq {
  method?: string
  body?: FeedbackBody | string
  headers?: Record<string, string | string[] | undefined>
}

interface VercelRes {
  status: (code: number) => VercelRes
  json: (data: Record<string, unknown>) => void
  setHeader: (name: string, value: string) => void
}

function asTrimmedString(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return ""
  return value.trim().slice(0, maxLen)
}

// Best-effort per-instance rate limit (serverless instances are short-lived,
// so this only blunts bursts from a single client; it is not a hard quota).
const RATE_WINDOW_MS = 10 * 60 * 1000
const RATE_MAX_REQUESTS = 5
const rateBuckets = new Map<string, number[]>()

function clientKey(req: VercelReq): string {
  const fwd = req.headers?.["x-forwarded-for"]
  const raw = Array.isArray(fwd) ? fwd[0] : fwd
  return (raw?.split(",")[0] ?? "").trim() || "unknown"
}

function isRateLimited(key: string, now = Date.now()): boolean {
  const recent = (rateBuckets.get(key) ?? []).filter((t) => now - t < RATE_WINDOW_MS)
  if (recent.length >= RATE_MAX_REQUESTS) {
    rateBuckets.set(key, recent)
    return true
  }
  recent.push(now)
  rateBuckets.set(key, recent)
  if (rateBuckets.size > 1000) {
    for (const [k, times] of rateBuckets) {
      if (!times.some((t) => now - t < RATE_WINDOW_MS)) rateBuckets.delete(k)
    }
  }
  return false
}

function neutralizeCodeFences(value: string): string {
  return value.replace(/`{3,}/g, "'''")
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function parseBody(body: VercelReq["body"]): FeedbackBody {
  if (!body) return {}
  if (typeof body === "string") {
    try {
      const parsed: unknown = JSON.parse(body)
      return typeof parsed === "object" && parsed !== null
        ? (parsed as FeedbackBody)
        : {}
    } catch {
      return {}
    }
  }
  return body
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader("Cache-Control", "no-store")

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST")
    res.status(405).json({ error: "Method not allowed" })
    return
  }

  const body = parseBody(req.body)
  if (asTrimmedString(body._honey, 100)) {
    res.status(200).json({ ok: true })
    return
  }
  const emailRaw = asTrimmedString(body.email, 200)
  const email = EMAIL_RE.test(emailRaw) ? emailRaw : ""
  const message = asTrimmedString(body.message, 4000)
  const report = asTrimmedString(body.report, 8000)

  if (!message) {
    res.status(400).json({ error: "Message is required" })
    return
  }

  if (isRateLimited(clientKey(req))) {
    res.setHeader("Retry-After", String(Math.ceil(RATE_WINDOW_MS / 1000)))
    res.status(429).json({ error: "Too many reports, please try again later" })
    return
  }

  const discordUrl = process.env.DISCORD_WEBHOOK_URL
  const resendKey = process.env.RESEND_API_KEY
  const toEmail = process.env.FEEDBACK_TO_EMAIL || "info.adivi@gmail.com"
  const fromEmail =
    process.env.FEEDBACK_FROM_EMAIL || "Addhole Feedback <onboarding@resend.dev>"

  if (discordUrl) {
    const sections = [
      `**New Addhole bug report**`,
      email ? `**Email:** ${email}` : `**Email:** *(not provided)*`,
      `**Description:**\n${message.slice(0, 1200)}`,
    ]
    if (report) {
      sections.push(`**Diagnostics:**\n\`\`\`\n${neutralizeCodeFences(report.slice(0, 1500))}\n\`\`\``)
    }

    const discordResp = await fetch(discordUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: sections.join("\n\n").slice(0, 1990),
        // Never let user-supplied text ping @everyone / @here / roles / users.
        allowed_mentions: { parse: [] },
      }),
    })

    if (!discordResp.ok) {
      res.status(502).json({ error: "Failed to deliver feedback" })
      return
    }

    res.status(200).json({ ok: true })
    return
  }

  if (resendKey) {
    const text = [
      email ? `From: ${email}` : "From: (not provided)",
      "",
      "Description:",
      message,
      report ? `\n---\n${report}` : "",
    ].join("\n")

    const emailResp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        reply_to: email || undefined,
        subject: "Addhole Bug Report / Feedback",
        text,
      }),
    })

    if (!emailResp.ok) {
      res.status(502).json({ error: "Failed to send feedback email" })
      return
    }

    res.status(200).json({ ok: true })
    return
  }

  res.status(503).json({
    error: "Feedback endpoint is not configured (set DISCORD_WEBHOOK_URL or RESEND_API_KEY)",
  })
}
