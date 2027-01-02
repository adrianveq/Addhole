import * as THREE from "three"

interface CurveSegment {
  curve: THREE.CatmullRomCurve3 | null
  a: THREE.Vector3
  b: THREE.Vector3
  length: number
}

export interface MixedClosedCurve {
  evaluate: (t: number) => THREE.Vector3
  sample: (count: number) => THREE.Vector3[]
}

function buildOpenRuns(
  points: THREE.Vector3[],
  sharp: boolean[]
): THREE.Vector3[][] {
  const runs: THREE.Vector3[][] = []
  let start = 0
  for (let i = 1; i < points.length - 1; i++) {
    if (sharp[i]) {
      runs.push(points.slice(start, i + 1))
      start = i
    }
  }
  runs.push(points.slice(start))
  return runs
}

/**
 * Samples an open polyline where interior points marked `sharp: true` form crisp
 * corners and consecutive smooth points form centripetal Catmull-Rom splines.
 */
export function sampleOpenMixedCurve(
  points: THREE.Vector3[],
  sharp: boolean[],
  totalSegments?: number
): THREE.Vector3[] {
  const n = points.length
  if (n < 2) return points.map((p) => p.clone())
  if (n === 2) return [points[0].clone(), points[1].clone()]

  const hasSharp = sharp.slice(1, n - 1).some(Boolean)
  if (!hasSharp) {
    const segs = totalSegments ?? Math.min(96, Math.max(12, (n - 1) * 12))
    return new THREE.CatmullRomCurve3(points, false, "centripetal", 0.5).getPoints(segs)
  }

  const runs = buildOpenRuns(points, sharp)
  const out: THREE.Vector3[] = []
  for (let r = 0; r < runs.length; r++) {
    const run = runs[r]
    const pts =
      run.length >= 3
        ? new THREE.CatmullRomCurve3(run, false, "centripetal", 0.5).getPoints(
            Math.min(48, Math.max(8, (run.length - 1) * 12))
          )
        : [run[0].clone(), run[1].clone()]
    for (let i = r === 0 ? 0 : 1; i < pts.length; i++) {
      out.push(pts[i])
    }
  }
  return out
}

/**
 * Builds a closed curve evaluator & sampler where points marked `sharp: true`
 * form crisp corners and spans between them are smooth centripetal splines
 * (or straight segments when a span has only 2 points).
 */
export function buildMixedClosedCurve(
  points: THREE.Vector3[],
  sharp: boolean[]
): MixedClosedCurve {
  const n = points.length
  if (n < 3) {
    const fallback = (t: number) =>
      n === 0
        ? new THREE.Vector3()
        : n === 1
          ? points[0].clone()
          : points[0].clone().lerp(points[1], Math.max(0, Math.min(1, t)))
    return {
      evaluate: fallback,
      sample: (count) =>
        Array.from({ length: Math.max(1, count) }, (_, i) =>
          fallback(i / Math.max(1, count))
        ),
    }
  }

  const sharpIndices: number[] = []
  for (let i = 0; i < n; i++) {
    if (sharp[i]) sharpIndices.push(i)
  }

  if (sharpIndices.length === 0) {
    const closed = new THREE.CatmullRomCurve3(points, true, "centripetal", 0.5)
    return {
      evaluate: (t) => closed.getPoint((((t % 1) + 1) % 1)),
      sample: (count) => {
        const c = Math.max(3, Math.round(count))
        return Array.from({ length: c }, (_, i) => closed.getPoint(i / c))
      },
    }
  }

  // Split closed cycle into runs starting and ending on sharp corners
  const segments: CurveSegment[] = []
  for (let s = 0; s < sharpIndices.length; s++) {
    const startIdx = sharpIndices[s]
    const endIdx = sharpIndices[(s + 1) % sharpIndices.length]
    const run: THREE.Vector3[] = [points[startIdx].clone()]
    let idx = (startIdx + 1) % n
    while (idx !== endIdx) {
      run.push(points[idx].clone())
      idx = (idx + 1) % n
    }
    run.push(points[endIdx].clone())

    if (run.length >= 3) {
      const curve = new THREE.CatmullRomCurve3(run, false, "centripetal", 0.5)
      const len = Math.max(1e-4, curve.getLength())
      segments.push({ curve, a: run[0], b: run[run.length - 1], length: len })
    } else {
      const len = Math.max(1e-4, run[0].distanceTo(run[1]))
      segments.push({ curve: null, a: run[0], b: run[1], length: len })
    }
  }

  const totalLen = Math.max(
    1e-4,
    segments.reduce((acc, seg) => acc + seg.length, 0)
  )

  const evaluate = (t: number): THREE.Vector3 => {
    const u = (((t % 1) + 1) % 1) * totalLen
    let acc = 0
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]
      if (u <= acc + seg.length || i === segments.length - 1) {
        const localT = Math.max(0, Math.min(1, (u - acc) / seg.length))
        return seg.curve ? seg.curve.getPoint(localT) : seg.a.clone().lerp(seg.b, localT)
      }
      acc += seg.length
    }
    return points[sharpIndices[0]].clone()
  }

  const sample = (count: number): THREE.Vector3[] => {
    const c = Math.max(3, Math.round(count))
    // Distribute samples by arc length while ensuring every sharp corner is hit exactly
    const out: THREE.Vector3[] = []
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]
      const segSteps = Math.max(
        seg.curve ? 4 : 1,
        Math.round((seg.length / totalLen) * c)
      )
      for (let k = 0; k < segSteps; k++) {
        const localT = k / segSteps
        out.push(seg.curve ? seg.curve.getPoint(localT) : seg.a.clone().lerp(seg.b, localT))
      }
    }
    return out
  }

  return { evaluate, sample }
}
