const CODE_FILE_EXT_RE = /\.(tsx|ts|jsx|js|mjs|cjs|css|json|md|html|yml|yaml|wasm)\b/i

/**
 * Strips developer-only file lists and unit-test parentheticals from changelog items
 * while keeping user-facing terms (3MF, STL, PDF, Ctrl+G, 60k, .aho, etc.) intact.
 */
export function formatChangelogItemForUser(item: string): string {
  const withoutParens = item.replace(/\s*\(([^()]*)\)/g, (match, inner: string) => {
    const trimmed = inner.trim()
    if (!CODE_FILE_EXT_RE.test(trimmed)) return match
    if (
      /\b(with\s+(?:expanded\s+)?unit\s+tests|with\s+tests|z\s+testami|unit\s+tests)\b/i.test(
        trimmed
      )
    ) {
      return ""
    }
    // Pure filename / identifier list (e.g. `BevelSection.tsx`, `useBevelActions.ts`, `translations.ts`)
    const parts = trimmed
      .split(/[,/]+/)
      .map((p) => p.replace(/`/g, "").trim())
      .filter(Boolean)
    if (
      parts.length > 0 &&
      parts.every((p) => /^[A-Za-z0-9_.\-*]+$/.test(p) && CODE_FILE_EXT_RE.test(p))
    ) {
      return ""
    }
    return match
  })

  return withoutParens
    .replace(/\s+([,.:;])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim()
}
