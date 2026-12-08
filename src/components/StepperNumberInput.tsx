import * as React from "react"

export function StepperNumberInput({
  stepBy,
  segmented,
  style,
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  stepBy?: number
  segmented?: boolean
}) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [hoveredBtn, setHoveredBtn] = React.useState<"dec" | "inc" | null>(
    null
  )

  const stepBtnClass = (side: "dec" | "inc") =>
    hoveredBtn === side ? " adivi-stepper-btn--hot" : ""

  const step = (direction: -1 | 1) => {
    const input = inputRef.current
    if (!input) return
    const current = parseFloat(input.value)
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
    const decimals =
      amount >= 1 ? 0 : Math.max(0, (String(amount).split(".")[1]?.length ?? 0))
    const nextValue =
      decimals > 0 ? clamped.toFixed(decimals) : String(clamped)
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set
    setter?.call(input, nextValue)
    const syntheticEvent = {
      currentTarget: input,
      target: input,
    } as unknown as React.ChangeEvent<HTMLInputElement>
    props.onChange?.(syntheticEvent)
    props.onInput?.(
      syntheticEvent as unknown as React.FormEvent<HTMLInputElement>
    )
  }

  return (
    <div
      className={`adivi-stepper-input${
        segmented ? " adivi-stepper-input--segmented" : ""
      }`}
    >
      <button
        type="button"
        className={`adivi-stepper-btn${stepBtnClass("dec")}`}
        aria-label="Decrease"
        onMouseEnter={() => setHoveredBtn("dec")}
        onMouseLeave={() => setHoveredBtn(null)}
        onClick={() => step(-1)}
      >
        −
      </button>
      <input
        {...props}
        ref={inputRef}
        className={`adivi-num-input${className ? ` ${className}` : ""}`}
        type="number"
        style={style}
      />
      <button
        type="button"
        className={`adivi-stepper-btn${stepBtnClass("inc")}`}
        aria-label="Increase"
        onMouseEnter={() => setHoveredBtn("inc")}
        onMouseLeave={() => setHoveredBtn(null)}
        onClick={() => step(1)}
      >
        +
      </button>
    </div>
  )
}