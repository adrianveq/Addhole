interface FeedbackBody {
  email?: unknown
  message?: unknown
  report?: unknown
  _honey?: unknown
}

interface VercelReq {
  method?: string
  body?: FeedbackBody | string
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
  const email = asTrimmedString(body.email, 200)
  const message = asTrimmedString(body.message, 4000)
  const report = asTrimmedString(body.report, 8000)

  if (!message) {
    res.status(400).json({ error: "Message is required" })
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
      sections.push(`**Diagnostics:**\n\`\`\`\n${report.slice(0, 1500)}\n\`\`\``)
    }

    const discordResp = await fetch(discordUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: sections.join("\n\n").slice(0, 1990),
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
