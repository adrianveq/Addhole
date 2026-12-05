import type { BufferGeometry } from "three"

export function unshrinkWeldedVertices(geometry: BufferGeometry, voxelSize: number): void {
  const position = geometry.getAttribute("position")
  const index = geometry.getIndex()
  const groups = new Map<string, number>()
  const vertexGroups = new Uint32Array(position.count)
  const coordinates: number[] = []
  const neighbors: Set<number>[] = []

  for (let vertex = 0; vertex < position.count; vertex++) {
    const x = position.getX(vertex), y = position.getY(vertex), z = position.getZ(vertex)
    const key = `${Math.round(x * 1e5)}_${Math.round(y * 1e5)}_${Math.round(z * 1e5)}`
    let group = groups.get(key)
    if (group === undefined) {
      group = neighbors.length
      groups.set(key, group)
      coordinates.push(x, y, z)
      neighbors.push(new Set<number>())
    }
    vertexGroups[vertex] = group
  }

  const count = index ? index.count : position.count
  for (let t = 0; t + 2 < count; t += 3) {
    const a = vertexGroups[index ? index.getX(t) : t]
    const b = vertexGroups[index ? index.getX(t + 1) : t + 1]
    const c = vertexGroups[index ? index.getX(t + 2) : t + 2]
    if (a !== b) { neighbors[a].add(b); neighbors[b].add(a) }
    if (b !== c) { neighbors[b].add(c); neighbors[c].add(b) }
    if (c !== a) { neighbors[c].add(a); neighbors[a].add(c) }
  }

  let current = Float64Array.from(coordinates)
  let next = new Float64Array(current.length)
  const maxDelta = 0.35 * voxelSize
  for (let pass = 0; pass < 2; pass++) {
    for (let group = 0; group < neighbors.length; group++) {
      const offset = group * 3
      const adjacent = neighbors[group]
      let x = 0, y = 0, z = 0
      for (const neighbor of adjacent) {
        const n = neighbor * 3
        x += current[n]
        y += current[n + 1]
        z += current[n + 2]
      }
      if (adjacent.size === 0) {
        next[offset] = current[offset]
        next[offset + 1] = current[offset + 1]
        next[offset + 2] = current[offset + 2]
        continue
      }
      const dx = current[offset] - x / adjacent.size
      const dy = current[offset + 1] - y / adjacent.size
      const dz = current[offset + 2] - z / adjacent.size
      const length = Math.hypot(dx, dy, dz)
      const scale = length > maxDelta ? 0.4 * maxDelta / length : 0.4
      next[offset] = current[offset] + dx * scale
      next[offset + 1] = current[offset + 1] + dy * scale
      next[offset + 2] = current[offset + 2] + dz * scale
    }
    const previous = current
    current = next
    next = previous
  }

  for (let vertex = 0; vertex < position.count; vertex++) {
    const offset = vertexGroups[vertex] * 3
    position.setXYZ(vertex, current[offset], current[offset + 1], current[offset + 2])
  }
  position.needsUpdate = true
}
