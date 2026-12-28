import * as React from "react"

function formatFixedValue(
  value: React.InputHTMLAttributes<HTMLInputElement>["value"],
  decimals: number
): string {
  if (value === undefined || value === null || value === "") return ""
  const n =
    typeof value === "number"
      ? value
      : parseFloat(String(value).replace(",", "."))
  return Number.isFinite(n) ? n.toFixed(decimals) : String(value)
}

export function StepperNumberInput({
  stepBy,
  segmented,
  decimals,
  style,
  className,
  onFocus,
  onChange,
  onBlur,
  onInput,
  value,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  stepBy?: number
  segmented?: boolean
  decimals?: number
}) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [hoveredBtn, setHoveredBtn] = React.useState<"dec" | "inc" | null>(
    null
  )
  const [isFocused, setIsFocused] = React.useState(false)
  const [draft, setDraft] = React.useState("")
  const lastValuePropRef = React.useRef(value)
  const emittedBySelfRef = React.useRef(false)

  React.useEffect(() => {
    if (
      decimals !== undefined &&
      isFocused &&
      value !== lastValuePropRef.current &&
      !emittedBySelfRef.current
    ) {
      setDraft(formatFixedValue(value, decimals))
    }
    emittedBySelfRef.current = false
    lastValuePropRef.current = value
  }, [value, decimals, isFocused])

  const stepBtnClass = (side: "dec" | "inc") =>
    hoveredBtn === side ? " addhole-stepper-btn--hot" : ""

  const displayedValue =
    decimals === undefined
      ? value
      : isFocused
        ? draft
        : formatFixedValue(value, decimals)

  const step = (direction: -1 | 1) => {
    const input = inputRef.current
    if (!input || props.disabled || input.disabled) return
    const current = parseFloat(input.value.replace(",", "."))
    const amount =
      stepBy ??
      (typeof props.step === "number"
        ? props.step
        : parseFloat(String(props.step)) || 1)
    const base = Number.isFinite(current) ? current : 0
    const next = base + amount * direction
    const min =
      typeof props.min === "number" ? props.min : parseFloat(String(props.min))
    const max =
      typeof props.max === "number" ? props.max : parseFloat(String(props.max))
    const clamped = Math.max(
      Number.isFinite(min) ? min : -Infinity,
      Math.min(Number.isFinite(max) ? max : Infinity, next)
    )
    const stepDec =
      amount >= 1 ? 0 : Math.max(0, (String(amount).split(".")[1]?.length ?? 0))
    const curDec = input.value.includes(".") ? input.value.split(".")[1].length : 0
    const effectiveDecimals =
      decimals !== undefined ? decimals : Math.max(stepDec, curDec)
    const nextValue =
      effectiveDecimals > 0 ? clamped.toFixed(effectiveDecimals) : String(clamped)
    if (decimals !== undefined && isFocused) {
      emittedBySelfRef.current = true
      setDraft(nextValue)
    }
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set
    setter?.call(input, nextValue)
    const syntheticEvent = {
      currentTarget: input,
      target: input,
    } as unknown as React.ChangeEvent<HTMLInputElement>
    onChange?.(syntheticEvent)
    onInput?.(
      syntheticEvent as unknown as React.FormEvent<HTMLInputElement>
    )
  }

  return (
    <div
      className={`addhole-stepper-input${
        segmented ? " addhole-stepper-input--segmented" : ""
      }`}
    >
      <button
        type="button"
        className={`addhole-stepper-btn${stepBtnClass("dec")}`}
        aria-label="Decrease"
        disabled={props.disabled}
        onMouseEnter={() => setHoveredBtn("dec")}
        onMouseLeave={() => setHoveredBtn(null)}
        onClick={() => step(-1)}
      >
        −
      </button>
      <input
        {...props}
        ref={inputRef}
        className={`addhole-num-input${className ? ` ${className}` : ""}`}
        type="number"
        value={displayedValue}
        onFocus={(e) => {
          if (decimals !== undefined) {
            setDraft(formatFixedValue(value, decimals))
            setIsFocused(true)
          }
          onFocus?.(e)
        }}
        onChange={(e) => {
          emittedBySelfRef.current = true
          onChange?.(e)
          if (decimals !== undefined) {
            setDraft(e.currentTarget.value)
          }
        }}
        onBlur={(e) => {
          onBlur?.(e)
          if (decimals !== undefined) {
            setIsFocused(false)
          }
        }}
        onInput={onInput}
        style={{ fontVariantNumeric: "tabular-nums", ...style }}
      />
      <button
        type="button"
        className={`addhole-stepper-btn${stepBtnClass("inc")}`}
        aria-label="Increase"
        disabled={props.disabled}
        onMouseEnter={() => setHoveredBtn("inc")}
        onMouseLeave={() => setHoveredBtn(null)}
        onClick={() => step(1)}
      >
        +
      </button>
    </div>
  )
}