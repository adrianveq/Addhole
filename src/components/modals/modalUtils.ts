import { LengthUnit } from "../../types/editor"
import { fmt } from "../../utils/format"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"

export function displayLengthText(value: string, unit: LengthUnit) {
  if (!value) return ""
  const parsed = Number(value)
  return Number.isFinite(parsed)
    ? fmt(lengthToDisplay(parsed, unit))
    : value
}

export function storeLengthText(value: string, unit: LengthUnit) {
  const parsed = parseFloat(value.replace(",", "."))
  return Number.isFinite(parsed)
    ? String(lengthFromDisplay(parsed, unit))
    : value
}
