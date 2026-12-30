export interface DespeckleOptions {
  /** Maximum connected opaque pixels to treat as noise. */
  maxPixels?: number
  /** Maximum bounding-box width or height (px) to treat as noise. */
  maxSpanPx?: number
  /** Minimum alpha (0..255) considered an ink pixel. */
  alphaThreshold?: number
}

/**
 * Removes tiny isolated ink specks (mesh decimation pinholes, rogue 1-triangle
 * creases) from an RGBA image buffer while keeping real lines and curves intact.
 */
export function despeckleRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: DespeckleOptions = {}
): number {
  const maxPixels = options.maxPixels ?? 42
  const maxSpanPx = options.maxSpanPx ?? 11
  const alphaThreshold = options.alphaThreshold ?? 16

  const total = width * height
  if (total === 0 || maxPixels <= 0 || maxSpanPx <= 0) return 0

  const visited = new Uint8Array(total)
  const queue: number[] = []
  const component: number[] = []
  let removed = 0

  for (let start = 0; start < total; start++) {
    if (visited[start]) continue
    if (data[start * 4 + 3] < alphaThreshold) continue

    visited[start] = 1
    queue.length = 0
    component.length = 0
    queue.push(start)

    let minX = start % width
    let maxX = minX
    let minY = (start - minX) / width
    let maxY = minY
    let count = 1
    let isSpeck = true
    component.push(start)

    for (let head = 0; head < queue.length; head++) {
      const idx = queue[head]
      const x = idx % width
      const y = (idx - x) / width

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= height) continue
        const row = ny * width
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue
          const nx = x + dx
          if (nx < 0 || nx >= width) continue
          const nIdx = row + nx
          if (visited[nIdx]) continue
          if (data[nIdx * 4 + 3] < alphaThreshold) continue

          visited[nIdx] = 1
          queue.push(nIdx)
          count++

          if (isSpeck) {
            if (nx < minX) minX = nx
            else if (nx > maxX) maxX = nx
            if (ny < minY) minY = ny
            else if (ny > maxY) maxY = ny

            if (
              count > maxPixels ||
              maxX - minX + 1 > maxSpanPx ||
              maxY - minY + 1 > maxSpanPx
            ) {
              isSpeck = false
              component.length = 0
            } else {
              component.push(nIdx)
            }
          }
        }
      }
    }

    if (isSpeck) {
      for (let i = 0; i < component.length; i++) {
        const p = component[i] * 4
        data[p] = 0
        data[p + 1] = 0
        data[p + 2] = 0
        data[p + 3] = 0
      }
      removed += component.length
    }
  }

  return removed
}
