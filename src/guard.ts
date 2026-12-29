// Notices a live credential on its way into the code. It looks for shapes that are almost never anything else, so a
// warning is worth reading; example values are left alone.
const SHAPES: [string, RegExp][] = [
  ["AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["private key", /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/],
  ["GitLab token", /\bglpat-[A-Za-z0-9_-]{20,}\b/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{20,}\b/],
  ["Stripe live key", /\b[rs]k_live_[A-Za-z0-9]{20,}\b/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{30,}\b/],
  ["OpenAI key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}\b/],
  ["npm token", /\bnpm_[A-Za-z0-9]{36}\b/],
  ["AWS secret key", /aws_secret_access_key["']?\s{0,3}[:=]\s{0,3}["']?[A-Za-z0-9/+]{40}(?![A-Za-z0-9/+])/i],
  ["SendGrid key", /\bSG\.[\w-]{22}\.[\w-]{43}\b/],
  ["Hugging Face token", /\bhf_[A-Za-z0-9]{34,}\b/],
  ["Google client secret", /\bGOCSPX-[\w-]{28}\b/],
  ["Slack webhook", /\bhooks\.slack\.com\/services\/T\w+\/B\w+\/\w{20,}/],
  [
    "connection string with a password",
    /\b(?:postgres(?:ql)?|mysql2?|mariadb|mongodb|rediss?|amqps?|mssql|sqlserver|https?)(?:\+\w+)?:\/\/[^\s:/@"']*:(?![${<%]|\d{1,5}[\/?#])[^\s@"'<>]{6,}@(?!(?:localhost|127\.0\.0\.1|db|postgres|mysql|redis|mongo)(?:[:\/"'\s]|$))[\w.-]+/i,
  ],
]
const EXAMPLE = /example|sample|dummy|placeholder|changeme|your[_-]|xxxx|\.\.\.|<[^>]+>/i
/** `all` looks at every line, also at ones no hand has written: for what is about to leave this computer. */
export function credentials(text: string, all = false): { what: string; line: number }[] {
  // Long rows are bundled or minified: not written by hand.
  const rows = text.split("\n").map((row) => (row.length > 20_000 && !all ? "" : row))
  // Most texts hold none of these, and one look at the whole shows it. Row by row takes a hundred times as long.
  const whole = rows.join("\n")
  const near = SHAPES.filter(([, shape]) => shape.test(whole))
  if (!near.length) return []
  return rows
    .flatMap((row, i) => {
      // Only the match itself tells an example from the real thing; what surrounds it may be anything.
      const hit = near.find(([, re]) => {
        // Beside an example there can be a real one.
        return [...row.matchAll(new RegExp(re.source, `${re.flags}g`))].some((m) => !EXAMPLE.test(m[0]))
      })
      return hit ? [{ what: hit[0], line: i + 1 }] : []
    })
    .slice(0, 5)
}
