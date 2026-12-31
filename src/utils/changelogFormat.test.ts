import { describe, expect, it } from "vitest"
import { formatChangelogItemForUser } from "./changelogFormat"

describe("formatChangelogItemForUser", () => {
  it("strips developer filename lists from bold headings while keeping user terms", () => {
    const en =
      "**Bevel Too-Dense Message (`BevelSection.tsx`, `useBevelActions.ts`, `translations.ts`)**: Consolidated duplicate Bevel density error strings into a single concise message (`60k`)."
    expect(formatChangelogItemForUser(en)).toBe(
      "**Bevel Too-Dense Message**: Consolidated duplicate Bevel density error strings into a single concise message (`60k`)."
    )
  })

  it("strips unit-test parentheticals in EN and PL bullets", () => {
    expect(
      formatChangelogItemForUser(
        "Added auto-arrange to pack models neatly onto the plate (with unit tests in `plateArrange.test.ts`)."
      )
    ).toBe("Added auto-arrange to pack models neatly onto the plate.")

    expect(
      formatChangelogItemForUser(
        "Dodano podtryby **Punkty**, **Krawędź** i **Okrąg Ø** (z testami w `measureGeometry.test.ts`)."
      )
    ).toBe("Dodano podtryby **Punkty**, **Krawędź** i **Okrąg Ø**.")
  })

  it("preserves user-facing formats, shortcuts, and product names", () => {
    const text =
      "Export `3MF` and `STL` (single mesh), press `Ctrl+G`, and save `.aho` backups for Bambu Studio and PDF drawings."
    expect(formatChangelogItemForUser(text)).toBe(text)
  })
})
