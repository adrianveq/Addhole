import { readFile } from "node:fs/promises"
import { expect, test } from "@playwright/test"

test.describe("Addhole E2E smoke tests", () => {
  test("1. boots with WebGL canvas and zero console/page errors", async ({ page }) => {
    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    page.on("pageerror", (err) => pageErrors.push(err.message))
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text())
    })

    await page.goto("/")
    await expect(page.getByTestId("empty-scene-drop")).toBeVisible({ timeout: 20_000 })
    const canvas = page.locator("canvas").first()
    await expect(canvas).toBeVisible()
    const box = await canvas.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.width).toBeGreaterThan(100)
    expect(box!.height).toBeGreaterThan(100)

    expect(pageErrors).toEqual([])
    expect(consoleErrors).toEqual([])
  })

  test("2. adds a box and cylinder hole, then groups with Ctrl+G", async ({ page }) => {
    await page.goto("/")
    await expect(page.getByTestId("empty-scene-drop")).toBeVisible({ timeout: 20_000 })

    await page.getByTestId("empty-scene-drop").click()
    await page.getByTestId("add-shape-prim-box").click()
    await expect(page.getByTestId("objects-count")).toHaveText("(1)", { timeout: 15_000 })

    await page.getByTestId("toolbar-add-shape").click()
    await page.getByTestId("add-shape-mode-hole").click()
    await page.getByTestId("add-shape-prim-cylinder").click()
    await expect(page.getByTestId("objects-count")).toHaveText("(2)", { timeout: 15_000 })

    await page.keyboard.press("Control+a")
    await page.keyboard.press("Control+g")
    await expect(page.getByTestId("objects-count")).toHaveText("(1)", { timeout: 20_000 })
  })

  test("3. cuts a box with plane cut and supports Undo/Redo", async ({ page }) => {
    await page.goto("/")
    await expect(page.getByTestId("empty-scene-drop")).toBeVisible({ timeout: 20_000 })

    await page.getByTestId("empty-scene-drop").click()
    await page.getByTestId("add-shape-prim-box").click()
    await expect(page.getByTestId("objects-count")).toHaveText("(1)", { timeout: 15_000 })

    await page.getByTestId("tool-cut").click()
    await page.getByTestId("cut-apply-btn").click()
    await expect(page.getByTestId("objects-count")).toHaveText("(2)", { timeout: 20_000 })

    await page.keyboard.press("Control+z")
    await expect(page.getByTestId("objects-count")).toHaveText("(1)", { timeout: 15_000 })

    await page.keyboard.press("Control+y")
    await expect(page.getByTestId("objects-count")).toHaveText("(2)", { timeout: 15_000 })
  })

  test("4. adds primitives and exports valid STL and 3MF", async ({ page }) => {
    await page.goto("/")
    await expect(page.getByTestId("empty-scene-drop")).toBeVisible({ timeout: 20_000 })

    await page.getByTestId("empty-scene-drop").click()
    await page.getByTestId("add-shape-prim-box").click()
    await expect(page.getByTestId("objects-count")).toHaveText("(1)", { timeout: 15_000 })

    await page.getByTestId("toolbar-add-shape").click()
    await page.getByTestId("add-shape-mode-solid").click()
    await page.getByTestId("add-shape-prim-cylinder").click()
    await expect(page.getByTestId("objects-count")).toHaveText("(2)", { timeout: 15_000 })

    // Export STL
    await page.getByTestId("export-modal-open").click()
    await page.getByTestId("export-format-stl").click()
    const [stlDownload] = await Promise.all([
      page.waitForEvent("download", { timeout: 20_000 }),
      page.getByTestId("export-confirm-btn").click(),
    ])
    expect(stlDownload.suggestedFilename().toLowerCase()).toMatch(/\.stl$/)
    const stlPath = await stlDownload.path()
    expect(stlPath).toBeTruthy()
    const stlBytes = await readFile(stlPath!)
    expect(stlBytes.length).toBeGreaterThan(84)

    // Export 3MF
    await page.getByTestId("export-modal-open").click()
    await page.getByTestId("export-format-3mf").click()
    const [mfDownload] = await Promise.all([
      page.waitForEvent("download", { timeout: 20_000 }),
      page.getByTestId("export-confirm-btn").click(),
    ])
    expect(mfDownload.suggestedFilename().toLowerCase()).toMatch(/\.3mf$/)
    const mfPath = await mfDownload.path()
    expect(mfPath).toBeTruthy()
    const mfBytes = await readFile(mfPath!)
    expect(mfBytes.length).toBeGreaterThan(100)
    expect(mfBytes[0]).toBe(0x50) // 'P'
    expect(mfBytes[1]).toBe(0x4b) // 'K'
  })

  test("5. restores project from IndexedDB autosave after reload", async ({ page }) => {
    await page.goto("/")
    await expect(page.getByTestId("empty-scene-drop")).toBeVisible({ timeout: 20_000 })

    await page.getByTestId("empty-scene-drop").click()
    await page.getByTestId("add-shape-prim-box").click()
    await expect(page.getByTestId("objects-count")).toHaveText("(1)", { timeout: 15_000 })

    // Wait until IndexedDB actually persists the autosave manifest before reloading
    await expect
      .poll(
        async () =>
          page.evaluate(
            () =>
              new Promise<number>((resolve) => {
                const req = indexedDB.open("Adivi3DStudioDB")
                req.onerror = () => resolve(-1)
                req.onsuccess = () => {
                  const db = req.result
                  if (!db.objectStoreNames.contains("autosave")) {
                    db.close()
                    return resolve(0)
                  }
                  const tx = db.transaction("autosave", "readonly")
                  const get = tx.objectStore("autosave").get("latest")
                  get.onerror = () => {
                    db.close()
                    resolve(-1)
                  }
                  get.onsuccess = () => {
                    const count = Array.isArray(get.result?.objects)
                      ? get.result.objects.length
                      : 0
                    db.close()
                    resolve(count)
                  }
                }
              })
          ),
        { timeout: 10_000 }
      )
      .toBe(1)
    await page.reload()

    await expect(page.getByTestId("objects-count")).toHaveText("(1)", { timeout: 20_000 })
    await expect(page.getByTestId("empty-scene-drop")).toBeHidden()
  })
})
