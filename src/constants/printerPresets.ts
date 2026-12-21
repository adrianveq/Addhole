export interface PrinterPreset {
  id: string
  /** Printer technology category */
  type: "fdm" | "resin"
  /** Short preset label shown in Plate Settings */
  label: string
  /** Subtle vertical text rendered along the left edge of the build plate */
  plateLabel: string
  /** Build plate width (X) in cm (1 mm = 0.1 cm) */
  widthCm: number
  /** Build plate depth (Y) in cm (1 mm = 0.1 cm) */
  depthCm: number
  /** Recommended major grid step in cm */
  majorStepCm: number
  /** Grouped printer models sharing this build plate size */
  models: string
}

/**
 * Grouped build plate presets for popular current FDM and resin (MSLA) 3D printers.
 * Same-brand printers with identical build plates are grouped into one entry.
 */
export const PRINTER_PRESETS: PrinterPreset[] = [
  // FDM
  {
    id: "bambu-a1-mini",
    type: "fdm",
    label: "Bambu Lab A1 mini",
    plateLabel: "Bambu Lab A1 mini",
    widthCm: 18,
    depthCm: 18,
    majorStepCm: 5,
    models: "Bambu Lab A1 mini",
  },
  {
    id: "creality-220",
    type: "fdm",
    label: "Creality Ender 3 V3 / K1",
    plateLabel: "Creality Ender 3 V3 / K1",
    widthCm: 22,
    depthCm: 22,
    majorStepCm: 5,
    models: "Creality Ender 3 V3 / SE / KE, K1, K1C",
  },
  {
    id: "flashforge-5m",
    type: "fdm",
    label: "Flashforge Adventurer 5M",
    plateLabel: "Flashforge Adventurer 5M",
    widthCm: 22,
    depthCm: 22,
    majorStepCm: 5,
    models: "Flashforge Adventurer 5M / 5M Pro",
  },
  {
    id: "prusa-mk4",
    type: "fdm",
    label: "Prusa MK3 / MK4 / MK4S",
    plateLabel: "Prusa MK3 / MK4 / MK4S",
    widthCm: 25,
    depthCm: 21,
    majorStepCm: 5,
    models: "Prusa MK3, MK3S+, MK4, MK4S",
  },
  {
    id: "prusa-core-one",
    type: "fdm",
    label: "Prusa CORE One",
    plateLabel: "Prusa CORE One",
    widthCm: 25,
    depthCm: 22,
    majorStepCm: 5,
    models: "Prusa CORE One",
  },
  {
    id: "anycubic-kobra-3",
    type: "fdm",
    label: "Anycubic Kobra 3 / S1",
    plateLabel: "Anycubic Kobra 3 / S1",
    widthCm: 25,
    depthCm: 25,
    majorStepCm: 5,
    models: "Anycubic Kobra 3, Kobra S1",
  },
  {
    id: "bambu-256",
    type: "fdm",
    label: "Bambu Lab A1 / P / X",
    plateLabel: "Bambu Lab A1 / P / X",
    widthCm: 25.6,
    depthCm: 25.6,
    majorStepCm: 5,
    models: "Bambu Lab A1, P1P, P1S, X1C",
  },
  {
    id: "elegoo-centauri-carbon",
    type: "fdm",
    label: "Elegoo Centauri Carbon",
    plateLabel: "Elegoo Centauri Carbon",
    widthCm: 25.6,
    depthCm: 25.6,
    majorStepCm: 5,
    models: "Elegoo Centauri / Centauri Carbon",
  },
  {
    id: "creality-k1-max",
    type: "fdm",
    label: "K1 Max / Voron 300",
    plateLabel: "K1 Max · Voron 300",
    widthCm: 30,
    depthCm: 30,
    majorStepCm: 5,
    models: "Creality K1 Max, Voron 2.4 / Trident 300",
  },
  {
    id: "qidi-plus-4",
    type: "fdm",
    label: "Qidi Plus 4",
    plateLabel: "Qidi Plus 4",
    widthCm: 30.5,
    depthCm: 30.5,
    majorStepCm: 5,
    models: "Qidi Plus 4",
  },
  {
    id: "elegoo-neptune-4-plus",
    type: "fdm",
    label: "Elegoo Neptune 4 Plus",
    plateLabel: "Elegoo Neptune 4 Plus",
    widthCm: 32,
    depthCm: 32,
    majorStepCm: 5,
    models: "Elegoo Neptune 4 Plus",
  },
  {
    id: "bambu-h2d",
    type: "fdm",
    label: "Bambu Lab H2D",
    plateLabel: "Bambu Lab H2D",
    widthCm: 35,
    depthCm: 32,
    majorStepCm: 5,
    models: "Bambu Lab H2D",
  },
  {
    id: "creality-k2-plus",
    type: "fdm",
    label: "K2 Plus / Voron 350",
    plateLabel: "K2 Plus · Voron 350",
    widthCm: 35,
    depthCm: 35,
    majorStepCm: 5,
    models: "Creality K2 Plus, Voron 2.4 350",
  },
  {
    id: "prusa-xl",
    type: "fdm",
    label: "Prusa XL",
    plateLabel: "Prusa XL",
    widthCm: 36,
    depthCm: 36,
    majorStepCm: 5,
    models: "Prusa XL",
  },
  {
    id: "elegoo-neptune-4-max",
    type: "fdm",
    label: "Elegoo Neptune 4 Max",
    plateLabel: "Elegoo Neptune 4 Max",
    widthCm: 42,
    depthCm: 42,
    majorStepCm: 5,
    models: "Elegoo Neptune 4 Max",
  },

  // Resin (MSLA) — sorted by build plate size (X, then Y)
  {
    id: "formlabs-form-3",
    type: "resin",
    label: "Formlabs Form 3+ / 3B+",
    plateLabel: "Formlabs Form 3+",
    widthCm: 14.5,
    depthCm: 14.5,
    majorStepCm: 5,
    models: "Formlabs Form 3, Form 3+, Form 3B+",
  },
  {
    id: "elegoo-mars-5",
    type: "resin",
    label: "Elegoo Mars 5 / Ultra",
    plateLabel: "Elegoo Mars 5 / Ultra",
    widthCm: 15.3,
    depthCm: 7.8,
    majorStepCm: 2,
    models: "Elegoo Mars 5, Mars 5 Ultra",
  },
  {
    id: "anycubic-photon-mono-4",
    type: "resin",
    label: "Anycubic Photon Mono 4",
    plateLabel: "Anycubic Photon Mono 4",
    widthCm: 15.3,
    depthCm: 8.7,
    majorStepCm: 2,
    models: "Anycubic Photon Mono 4, Mono 4 Ultra",
  },
  {
    id: "formlabs-form-4",
    type: "resin",
    label: "Formlabs Form 4 / 4B",
    plateLabel: "Formlabs Form 4",
    widthCm: 20,
    depthCm: 12.5,
    majorStepCm: 5,
    models: "Formlabs Form 4, Form 4B",
  },
  {
    id: "elegoo-saturn-4",
    type: "resin",
    label: "Elegoo Saturn 3 / 4 / Ultra",
    plateLabel: "Elegoo Saturn 3 / 4",
    widthCm: 21.9,
    depthCm: 12.3,
    majorStepCm: 5,
    models: "Elegoo Saturn 3, Saturn 3 Ultra, Saturn 4, Saturn 4 Ultra",
  },
  {
    id: "anycubic-photon-m7",
    type: "resin",
    label: "Anycubic Photon M7 / Pro",
    plateLabel: "Anycubic Photon M7",
    widthCm: 22.3,
    depthCm: 12.6,
    majorStepCm: 5,
    models: "Anycubic Photon Mono M7, M7 Pro",
  },
  {
    id: "phrozen-mighty-revo",
    type: "resin",
    label: "Phrozen Sonic Mighty Revo",
    plateLabel: "Phrozen Mighty Revo",
    widthCm: 22.3,
    depthCm: 12.6,
    majorStepCm: 5,
    models: "Phrozen Sonic Mighty Revo 14K",
  },
  {
    id: "uniformation-gk2-gk3",
    type: "resin",
    label: "Uniformation GKtwo / GK3",
    plateLabel: "Uniformation GKtwo / GK3",
    widthCm: 22.8,
    depthCm: 12.8,
    majorStepCm: 5,
    models: "Uniformation GKtwo, GK3",
  },
  {
    id: "elegoo-jupiter-se",
    type: "resin",
    label: "Elegoo Jupiter SE",
    plateLabel: "Elegoo Jupiter SE",
    widthCm: 27.8,
    depthCm: 15.7,
    majorStepCm: 5,
    models: "Elegoo Jupiter SE",
  },
  {
    id: "anycubic-photon-m7-max",
    type: "resin",
    label: "Anycubic Photon M7 Max",
    plateLabel: "Anycubic Photon M7 Max",
    widthCm: 29.8,
    depthCm: 16.4,
    majorStepCm: 5,
    models: "Anycubic Photon Mono M7 Max",
  },
  {
    id: "phrozen-mega-8k-s",
    type: "resin",
    label: "Phrozen Sonic Mega 8K S",
    plateLabel: "Phrozen Mega 8K S",
    widthCm: 33,
    depthCm: 18.5,
    majorStepCm: 5,
    models: "Phrozen Sonic Mega 8K S",
  },
  {
    id: "formlabs-form-4l",
    type: "resin",
    label: "Formlabs Form 4L / 4BL",
    plateLabel: "Formlabs Form 4L",
    widthCm: 35.3,
    depthCm: 19.6,
    majorStepCm: 5,
    models: "Formlabs Form 4L, Form 4BL",
  },
]

export function formatPlateMm(widthCm: number, depthCm: number): string {
  const w = Math.round(widthCm * 10)
  const d = Math.round(depthCm * 10)
  return `${w}×${d} mm`
}

export function findMatchingPrinterPreset(
  widthCm: number,
  depthCm: number,
  plateLabel?: string
): PrinterPreset | undefined {
  const exact = PRINTER_PRESETS.filter(
    (p) =>
      Math.abs(p.widthCm - widthCm) < 0.05 &&
      Math.abs(p.depthCm - depthCm) < 0.05
  )
  if (exact.length === 0) return undefined
  if (plateLabel) {
    const byLabel = exact.find((p) => p.plateLabel === plateLabel)
    if (byLabel) return byLabel
  }
  return exact[0]
}
