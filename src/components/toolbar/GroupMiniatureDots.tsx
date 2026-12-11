import * as React from "react"
import { GroupChild, SceneObject } from "../../types/editor"
import { assemblyChildSwatchColor } from "../../utils/objectGroups"
import { SolidCheckerIcon } from "../Icon"

const groupMiniatureDotBase: React.CSSProperties = {
  position: "absolute",
  width: 11,
  height: 11,
  borderRadius: 99,
  border: "1px solid rgba(255,255,255,0.7)",
}

function listChildSwatchColor(
  objects: SceneObject[],
  group: SceneObject,
  child: SceneObject | GroupChild | null | undefined
): string | undefined {
  if (!child) return assemblyChildSwatchColor(objects, group, undefined)
  if (!("id" in child)) {
    if (child.isHole) return "#F87171"
    return child.color
  }
  return assemblyChildSwatchColor(objects, group, child)
}

export function GroupMiniatureDots({
  objects,
  group,
  firstChild,
  secondChild,
}: {
  objects: SceneObject[]
  group: SceneObject
  firstChild: SceneObject | GroupChild | null
  secondChild: SceneObject | GroupChild | null
}) {
  const primary = firstChild ?? secondChild
  const secondary = secondChild ?? firstChild
  const topRight = listChildSwatchColor(objects, group, secondary)
  const bottomLeft = listChildSwatchColor(objects, group, primary)
  const renderDot = (
    color: string | undefined,
    corner: React.CSSProperties
  ) =>
    color === undefined ? (
      <span
        style={{
          ...groupMiniatureDotBase,
          ...corner,
          overflow: "hidden",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#334155",
        }}
      >
        <SolidCheckerIcon size={11} radius={5.5} tilePxAtSize={4} />
      </span>
    ) : (
      <span
        style={{
          ...groupMiniatureDotBase,
          ...corner,
          backgroundColor: color,
        }}
      />
    )
  return (
    <>
      {renderDot(topRight, { top: 0, right: 0 })}
      {renderDot(bottomLeft, { bottom: 0, left: 0 })}
    </>
  )
}
