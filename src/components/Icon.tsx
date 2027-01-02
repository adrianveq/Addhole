import * as React from "react"
import * as THREE from "three"
import { isGroupColorTransparent } from "../constants/editorConfig"

export function Icon({
  name,
  size = 14,
  strokeWidth = 2.4,
  accent = "#10727F",
}: {
  name: string
  size?: number
  strokeWidth?: number
  accent?: string
}) {
  const p = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    style: { display: "block" as const },
  }

  const map: Record<string, React.ReactNode> = {
    brand: (
      <>
        <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" stroke={accent} strokeWidth={2.2} />
        <path d="M8.5 15.5L12 7.5l3.5 8M9.6 13.2h4.8" stroke="#F8FAFC" strokeWidth={2.1} />
      </>
    ),
    upload: (
      <>
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="17 8 12 3 7 8" />
        <line x1="12" y1="3" x2="12" y2="15" />
      </>
    ),
    edit: (
      <>
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
      </>
    ),
    download: (
      <>
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </>
    ),
    save: (
      <>
        <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
        <polyline points="17 21 17 13 7 13 7 21" />
        <polyline points="7 3 7 8 15 8" />
      </>
    ),
    camera: (
      <>
        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
        <circle cx="12" cy="13" r="4" />
      </>
    ),
    objects: (
      <>
        <path d="m12 3 9 5-9 5-9-5 9-5z" />
        <path d="m3 12 9 5 9-5M3 16l9 5 9-5" />
      </>
    ),
    mesh: (
      <>
        <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3z" />
        <path d="m4 7.5 8 4.5 8-4.5M12 12v9M8 5.25v9l8 4.5" />
      </>
    ),
    gear: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </>
    ),
    marquee: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="3 3" />
        <polyline points="9 11 12 14 22 4" stroke={accent} />
      </>
    ),
    plus: (
      <>
        <line x1="12" y1="4" x2="12" y2="20" />
        <line x1="4" y1="12" x2="20" y2="12" />
      </>
    ),
    measure: (
      <>
        <path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z" />
        <path d="m14.5 12.5 2-2" />
        <path d="m11.5 9.5 2-2" />
        <path d="m8.5 6.5 2-2" />
        <path d="m17.5 15.5 2-2" />
      </>
    ),
    deform: (
      <>
        <path d="M12 4h9c-2.5 5-2.5 11 0 16h-9c2.5-5 2.5-11 0-16Z" />
        <line x1="2" y1="12" x2="9.5" y2="12" />
        <polyline points="6 8.5 9.5 12 6 15.5" />
      </>
    ),
    planeCut: (
      <>
        <path d="M3 12h18" strokeDasharray="2.5 2.5" />
        <path d="M6.5 3h11L16 8H8L6.5 3Z" />
        <path d="M8 16h8L17.5 21h-11L8 16Z" />
      </>
    ),
    bevel: (
      <>
        <path d="M4 20V14L14 4H20V20H4Z" />
        <path d="M4 14V4H14" strokeDasharray="2.2 2.2" opacity={0.55} />
      </>
    ),
    chamfer: (
      <>
        <path d="M3.5 20.5V18L18 3.5H20.5V20.5H3.5Z" strokeWidth={2.5} />
        <path d="M3.5 18V3.5H18" strokeDasharray="2.5 2.5" strokeWidth={2} opacity={0.5} />
      </>
    ),
    fillet: (
      <>
        <path d="M3.5 20.5V18A14.5 14.5 0 0 1 18 3.5H20.5V20.5H3.5Z" strokeWidth={2.5} />
        <path d="M3.5 18V3.5H18" strokeDasharray="2.5 2.5" strokeWidth={2} opacity={0.5} />
      </>
    ),
    solidIcon: (
      <>
        <circle cx="12" cy="12" r="8" fill="currentColor" stroke="none" />
      </>
    ),
    holeIcon: (
      <>
        <circle cx="12" cy="12" r="8" strokeDasharray="3 3.2" />
        <line x1="8.5" y1="12" x2="15.5" y2="12" />
      </>
    ),
    "arrow-up": (
      <>
        <line x1="12" y1="19" x2="12" y2="5" />
        <polyline points="5 12 12 5 19 12" />
      </>
    ),
    "arrow-down": (
      <>
        <line x1="12" y1="5" x2="12" y2="19" />
        <polyline points="19 12 12 19 5 12" />
      </>
    ),
    link: (
      <>
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      </>
    ),
    "chevron-down": <polyline points="6 9 12 15 18 9" />,
    "chevron-right": <polyline points="9 18 15 12 9 6" />,
    check: <polyline points="20 6 9 17 4 12" />,
    eye: (
      <>
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
    "eye-off": (
      <>
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </>
    ),
    trash: (
      <>
        <polyline points="3 6 5 6 21 6" />
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      </>
    ),
    lock: (
      <path
        fill="currentColor"
        stroke="none"
        d="M17 11h1.75A1.25 1.25 0 0 1 20 12.25v8.5A1.25 1.25 0 0 1 18.75 22H5.25A1.25 1.25 0 0 1 4 20.75v-8.5A1.25 1.25 0 0 1 5.25 11H7V8a5 5 0 0 1 10 0v3zm-8 0h6V8a3 3 0 1 0-6 0v3z"
      />
    ),
    unlock: (
      <>
        <path
          fill="currentColor"
          stroke="none"
          d="M17 11h1.75A1.25 1.25 0 0 1 20 12.25v8.5A1.25 1.25 0 0 1 18.75 22H5.25A1.25 1.25 0 0 1 4 20.75v-8.5A1.25 1.25 0 0 1 5.25 11H17z"
        />
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M7 11V6.5a4.5 4.5 0 0 1 8.5-2.2"
        />
      </>
    ),
    reset: (
      <>
        <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
        <path d="M3 3v5h5" />
      </>
    ),
    invert: (
      <>
        <path d="M7.5 4.5v15" />
        <path d="M3.75 8.25 7.5 4.5l3.75 3.75" />
        <path d="M16.5 19.5v-15" />
        <path d="M12.75 15.75 16.5 19.5l3.75-3.75" />
      </>
    ),
    undo: (
      <>
        <polyline points="9 14 4 9 9 4" />
        <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
      </>
    ),
    redo: (
      <>
        <polyline points="15 14 20 9 15 4" />
        <path d="M4 20v-7a4 4 0 0 1 4-4h12" />
      </>
    ),
    cut: (
      <>
        <rect x="8" y="8" width="11" height="11" rx="2" />
        <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" strokeDasharray="2.5 2" />
      </>
    ),
    copy: (
      <>
        <rect x="8" y="8" width="11" height="11" rx="2" />
        <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
      </>
    ),
    paste: (
      <>
        <path d="M9 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
        <path d="M9 3h6v4H9z" />
        <rect x="13" y="8" width="8" height="8" rx="1.5" />
      </>
    ),
    duplicate: (
      <>
        <rect x="4" y="4" width="12" height="12" rx="2" />
        <rect x="8" y="8" width="12" height="12" rx="2" />
      </>
    ),
    array: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </>
    ),
    arrayGrid: (
      <>
        <rect x="3" y="3" width="7.5" height="7.5" rx="1.8" fill="currentColor" stroke="none" />
        <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8" fill="currentColor" stroke="none" />
        <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8" fill="currentColor" stroke="none" />
        <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8" fill="currentColor" stroke="none" />
      </>
    ),
    arrayLinear: (
      <>
        <rect x="1" y="8.9" width="6.2" height="6.2" rx="1" fill="currentColor" stroke="none" />
        <rect x="8.9" y="8.9" width="6.2" height="6.2" rx="1" fill="currentColor" stroke="none" />
        <rect x="16.8" y="8.9" width="6.2" height="6.2" rx="1" fill="currentColor" stroke="none" />
      </>
    ),
    arrayRadial: (
      <>
        <circle cx="12" cy="12" r="7.5" strokeOpacity="0.55" />
        <circle cx="12" cy="4.5" r="2.6" fill="currentColor" stroke="none" />
        <circle cx="19.5" cy="12" r="2.6" fill="currentColor" stroke="none" />
        <circle cx="12" cy="19.5" r="2.6" fill="currentColor" stroke="none" />
        <circle cx="4.5" cy="12" r="2.6" fill="currentColor" stroke="none" />
      </>
    ),
    ban: (
      <>
        <circle cx="12" cy="12" r="8" />
        <line x1="6.34" y1="6.34" x2="17.66" y2="17.66" />
      </>
    ),
    more: (
      <>
        <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
        <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
        <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" />
      </>
    ),
    drop: (
      <>
        <path d="M12 3v14" />
        <polyline points="7 12 12 17 17 12" />
        <line x1="5" y1="21" x2="19" y2="21" />
      </>
    ),
    center: (
      <>
        <circle cx="12" cy="12" r="3" />
        <line x1="12" y1="2" x2="12" y2="6" />
        <line x1="12" y1="18" x2="12" y2="22" />
        <line x1="2" y1="12" x2="6" y2="12" />
        <line x1="18" y1="12" x2="22" y2="12" />
      </>
    ),
    focus: (
      <>
        <path d="M4 8V6a2 2 0 0 1 2-2h2" />
        <path d="M4 16v2a2 2 0 0 0 2 2h2" />
        <path d="M16 4h2a2 2 0 0 1 2 2v2" />
        <path d="M16 20h2a2 2 0 0 0 2-2v-2" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
    "lay-face": (
      <>
        <polygon points="12 3 20 9.5 12 15.5 4 9.5 12 3" />
        <polyline points="8.5 14 12 17.5 15.5 14" />
        <line x1="3" y1="21" x2="21" y2="21" stroke={accent} strokeWidth={2.4} />
      </>
    ),
    group: (
      <>
        <circle cx="9" cy="15" r="5.5" fill="currentColor" stroke="none" />
        <rect x="10" y="3" width="11" height="11" rx="2" fill="currentColor" stroke="none" />
        <path d="M3 8V4a1 1 0 0 1 1-1h4v2H5v3z" fill="currentColor" stroke="none" />
        <path d="M21 16v4a1 1 0 0 1-1 1h-4v-2h3v-3z" fill="currentColor" stroke="none" />
      </>
    ),
    ungroup: (
      <>
        <circle cx="7" cy="17" r="4.2" fill="currentColor" stroke="none" />
        <rect x="12.5" y="3" width="8.5" height="8.5" rx="1.8" fill="currentColor" stroke="none" />
        <line
          x1="5"
          y1="5"
          x2="19"
          y2="19"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeDasharray="3 2.5"
          strokeLinecap="butt"
        />
      </>
    ),
    split: (
      <>
        <circle cx="6" cy="7" r="2" />
        <circle cx="6" cy="17" r="2" />
        <line x1="8" y1="8" x2="19" y2="19" />
        <line x1="8" y1="16" x2="19" y2="5" />
      </>
    ),
    scissors: (
      <>
        <circle cx="6" cy="7" r="2" />
        <circle cx="6" cy="17" r="2" />
        <line x1="8" y1="8" x2="19" y2="19" />
        <line x1="8" y1="16" x2="19" y2="5" />
      </>
    ),
    simplify: (
      <>
        <polygon points="12 3 21 19 3 19 12 3" />
        <line x1="7.5" y1="11" x2="16.5" y2="11" />
      </>
    ),
    inflate: (
      <>
        <circle cx="12" cy="12" r="5" />
        <circle cx="12" cy="12" r="10.5" strokeDasharray="3 5" />
      </>
    ),
    hollow: (
      <>
        <path d="M4.5 4V18.5H19.5V4" strokeLinecap="butt" strokeLinejoin="miter" />
        <path d="M8.5 4V14H15.5V4" strokeLinecap="butt" strokeLinejoin="miter" />
      </>
    ),
    wireframe: (
      <>
        <path d="M12 2l8 4.5v11L12 22l-8-4.5v-11L12 2z" />
        <line x1="12" y1="11" x2="12" y2="22" />
        <line x1="12" y1="11" x2="20" y2="6.5" />
        <line x1="12" y1="11" x2="4" y2="6.5" />
      </>
    ),
    tris: (
      <path d="M3 20V5l18 15H3z" />
    ),
    magnet: (
      <g transform="rotate(35 12 12)">
        <path d="M4.5 4.5h3.8V12a3.7 3.7 0 0 0 7.4 0V4.5h3.8V12a7.5 7.5 0 0 1-15 0V4.5z" />
        <line x1="4.5" y1="8.3" x2="8.3" y2="8.3" />
        <line x1="15.7" y1="8.3" x2="19.5" y2="8.3" />
      </g>
    ),
    overhang: (
      <>
        <path d="M4 20V5h16v5H9.5v10" />
        <line x1="14.5" y1="13" x2="14.5" y2="20" strokeDasharray="1.8 3.2" />
        <line x1="19" y1="13" x2="19" y2="20" strokeDasharray="1.8 3.2" />
      </>
    ),
    quads: (
      <path d="M3 5L20 3L21 19L5 21Z" />
    ),
    "mirror-x": (
      <>
        <line x1="12" y1="2.5" x2="12" y2="21.5" stroke={accent} strokeWidth={2.4} strokeDasharray="3 2.5" />
        <polygon points="9.2 6 3 12 9.2 18 9.2 6" fill="currentColor" stroke="none" />
        <polygon points="14.8 6 21 12 14.8 18 14.8 6" fill="none" stroke="currentColor" strokeWidth={2} />
      </>
    ),
    "mirror-y": (
      <>
        <line x1="2.5" y1="12" x2="21.5" y2="12" stroke={accent} strokeWidth={2.4} strokeDasharray="3 2.5" />
        <polygon points="6 9.2 12 3 18 9.2 6 9.2" fill="currentColor" stroke="none" />
        <polygon points="6 14.8 12 21 18 14.8 6 14.8" fill="none" stroke="currentColor" strokeWidth={2} />
      </>
    ),
    "mirror-z": (
      <>
        <line x1="3.5" y1="20.5" x2="20.5" y2="3.5" stroke={accent} strokeWidth={2.4} strokeDasharray="3 2.5" />
        <polygon points="4 6 11 6 4 13 4 6" fill="currentColor" stroke="none" />
        <polygon points="20 18 13 18 20 11 20 18" fill="none" stroke="currentColor" strokeWidth={2} />
      </>
    ),
    transform: (
      <>
        <rect x="2" y="2" width="5.5" height="5.5" rx="1" fill="currentColor" stroke="none" />
        <rect x="16.5" y="2" width="5.5" height="5.5" rx="1" fill="currentColor" stroke="none" />
        <rect x="2" y="16.5" width="5.5" height="5.5" rx="1" fill="currentColor" stroke="none" />
        <rect x="16.5" y="16.5" width="5.5" height="5.5" rx="1" fill="currentColor" stroke="none" />
        <line x1="7.5" y1="4.75" x2="16.5" y2="4.75" strokeWidth={2.65} />
        <line x1="7.5" y1="19.25" x2="16.5" y2="19.25" strokeWidth={2.65} />
        <line x1="4.75" y1="7.5" x2="4.75" y2="16.5" strokeWidth={2.65} />
        <line x1="19.25" y1="7.5" x2="19.25" y2="16.5" strokeWidth={2.65} />
      </>
    ),
    move: (
      <>
        <polyline points="5 9 2 12 5 15" />
        <polyline points="9 5 12 2 15 5" />
        <polyline points="15 19 12 22 9 19" />
        <polyline points="19 9 22 12 19 15" />
        <line x1="2" y1="12" x2="22" y2="12" />
        <line x1="12" y1="2" x2="12" y2="22" />
      </>
    ),
    rotate: (
      <>
        <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
        <polyline points="21 3 21 8 16 8" />
      </>
    ),
    refresh: (
      <>
        <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
        <polyline points="3 3 3 8 8 8" />
        <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
        <polyline points="16 16 21 16 21 21" />
      </>
    ),
    scale: (
      <>
        <polyline points="15 3 21 3 21 9" />
        <polyline points="9 21 3 21 3 15" />
        <line x1="21" y1="3" x2="14" y2="10" />
        <line x1="3" y1="21" x2="10" y2="14" />
      </>
    ),
    ortho: (
      <>
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
        <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
        <line x1="12" y1="22.08" x2="12" y2="12" />
      </>
    ),
    persp: (
      <>
        <polygon points="4 4 15 4 20 9 20 20 9 20 4 15" />
        <polyline points="4 4 9 9 20 9" />
        <line x1="9" y1="9" x2="9" y2="20" />
      </>
    ),
    grid: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="4" />
        <line x1="3" y1="9" x2="21" y2="9" />
        <line x1="3" y1="15" x2="21" y2="15" />
        <line x1="9" y1="3" x2="9" y2="21" />
        <line x1="15" y1="3" x2="15" y2="21" />
      </>
    ),
    banana: (
      <>
        <path d="M4 17c4.5 2.5 11.5 1 15.5-5.5 1.8-2.9 2.1-5.8 1.5-7.5l-2.3.7c-.2 2.4-1.3 4.8-3.3 6.7-3.1 3-7.6 4.1-11.4 3.4L4 17z" />
        <path d="M19.5 4.2L21 2.5" />
      </>
    ),
    turntable: (
      <>
        <path d="M21 12a9 9 0 0 1-9 9 9 9 0 0 1-9-9" />
        <path d="M3 12a9 9 0 0 1 9-9 9 9 0 0 1 6.7 3" />
        <polyline points="19 3 19 7 15 7" />
      </>
    ),
    "align-x-min": (
      <>
        <line x1="3.5" y1="3" x2="3.5" y2="21" stroke={accent} strokeWidth={2.8} />
        <rect x="6.5" y="5.5" width="14" height="4.5" rx="1.2" fill="currentColor" stroke="none" />
        <rect x="6.5" y="14" width="8.5" height="4.5" rx="1.2" fill="currentColor" stroke="none" />
      </>
    ),
    "align-x-center": (
      <>
        <line x1="12" y1="2.5" x2="12" y2="21.5" stroke={accent} strokeWidth={2.8} />
        <rect x="4" y="5.5" width="16" height="4.5" rx="1.2" fill="currentColor" stroke="none" />
        <rect x="7" y="14" width="10" height="4.5" rx="1.2" fill="currentColor" stroke="none" />
      </>
    ),
    "align-x-max": (
      <>
        <line x1="20.5" y1="3" x2="20.5" y2="21" stroke={accent} strokeWidth={2.8} />
        <rect x="3.5" y="5.5" width="14" height="4.5" rx="1.2" fill="currentColor" stroke="none" />
        <rect x="9" y="14" width="8.5" height="4.5" rx="1.2" fill="currentColor" stroke="none" />
      </>
    ),
    "align-y-min": (
      <>
        <line x1="3" y1="20.5" x2="21" y2="20.5" stroke={accent} strokeWidth={2.8} />
        <rect x="5.5" y="3.5" width="4.5" height="14" rx="1.2" fill="currentColor" stroke="none" />
        <rect x="14" y="9" width="4.5" height="8.5" rx="1.2" fill="currentColor" stroke="none" />
      </>
    ),
    "align-y-center": (
      <>
        <line x1="2.5" y1="12" x2="21.5" y2="12" stroke={accent} strokeWidth={2.8} />
        <rect x="5.5" y="4" width="4.5" height="16" rx="1.2" fill="currentColor" stroke="none" />
        <rect x="14" y="7" width="4.5" height="10" rx="1.2" fill="currentColor" stroke="none" />
      </>
    ),
    "align-y-max": (
      <>
        <line x1="3" y1="3.5" x2="21" y2="3.5" stroke={accent} strokeWidth={2.8} />
        <rect x="5.5" y="6.5" width="4.5" height="14" rx="1.2" fill="currentColor" stroke="none" />
        <rect x="14" y="6.5" width="4.5" height="8.5" rx="1.2" fill="currentColor" stroke="none" />
      </>
    ),
    "align-z-min": (
      <>
        <line x1="3" y1="20.5" x2="21" y2="20.5" stroke={accent} strokeWidth={2.8} />
        <rect x="5.5" y="4.5" width="4.5" height="13" rx="1.2" fill="currentColor" stroke="none" />
        <rect x="14" y="10" width="4.5" height="7.5" rx="1.2" fill="currentColor" stroke="none" />
      </>
    ),
    "align-z-center": (
      <>
        <line x1="2.5" y1="12" x2="21.5" y2="12" stroke={accent} strokeWidth={2.8} />
        <rect x="5.5" y="4" width="4.5" height="16" rx="1.2" fill="currentColor" stroke="none" />
        <rect x="14" y="7.5" width="4.5" height="9" rx="1.2" fill="currentColor" stroke="none" />
      </>
    ),
    "align-z-max": (
      <>
        <line x1="3" y1="3.5" x2="21" y2="3.5" stroke={accent} strokeWidth={2.8} />
        <rect x="5.5" y="6.5" width="4.5" height="13" rx="1.2" fill="currentColor" stroke="none" />
        <rect x="14" y="6.5" width="4.5" height="7.5" rx="1.2" fill="currentColor" stroke="none" />
      </>
    ),
    "distribute-x": (
      <>
        <line x1="4.5" y1="3.5" x2="4.5" y2="20.5" stroke={accent} strokeWidth={2.4} strokeLinecap="round" />
        <rect x="8.5" y="5.5" width="7" height="13" rx="2" fill={accent} stroke="none" />
        <line x1="19.5" y1="3.5" x2="19.5" y2="20.5" stroke={accent} strokeWidth={2.4} strokeLinecap="round" />
      </>
    ),
    "distribute-y": (
      <>
        <line x1="3.5" y1="4.5" x2="20.5" y2="4.5" stroke={accent} strokeWidth={2.4} strokeLinecap="round" />
        <rect x="5.5" y="8.5" width="13" height="7" rx="2" fill={accent} stroke="none" />
        <line x1="3.5" y1="19.5" x2="20.5" y2="19.5" stroke={accent} strokeWidth={2.4} strokeLinecap="round" />
      </>
    ),
    "distribute-z": (
      <g transform="rotate(-45 12 12)">
        <line x1="4.5" y1="3.5" x2="4.5" y2="20.5" stroke={accent} strokeWidth={2.4} strokeLinecap="round" />
        <rect x="8.5" y="5.5" width="7" height="13" rx="2" fill={accent} stroke="none" />
        <line x1="19.5" y1="3.5" x2="19.5" y2="20.5" stroke={accent} strokeWidth={2.4} strokeLinecap="round" />
      </g>
    ),
    box: (
      <>
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
        <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
        <line x1="12" y1="22.08" x2="12" y2="12" />
      </>
    ),
    roundedBox: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <rect x="7" y="7" width="10" height="10" rx="2.5" />
      </>
    ),
    cylinder: (
      <>
        <ellipse cx="12" cy="5" rx="9" ry="3" />
        <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
        <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
      </>
    ),
    sphere: (
      <>
        <circle cx="12" cy="12" r="9" />
        <ellipse cx="12" cy="12" rx="9" ry="3.5" />
      </>
    ),
    hemisphere: (
      <>
        <path d="M3 15a9 9 0 0 1 18 0" />
        <ellipse cx="12" cy="15" rx="9" ry="3" />
      </>
    ),
    cone: (
      <>
        <path d="M12 3L4 19c0 1.5 3.6 2.5 8 2.5s8-1 8-2.5L12 3z" />
      </>
    ),
    pyramid: (
      <>
        <polygon points="12 3 3 18 12 21 21 18 12 3" />
        <line x1="12" y1="3" x2="12" y2="21" />
      </>
    ),
    prism: (
      <>
        <polygon points="12 2 20 7 20 17 12 22 4 17 4 7 12 2" />
      </>
    ),
    torus: (
      <>
        <ellipse cx="12" cy="12" rx="9" ry="5" />
        <ellipse cx="12" cy="12" rx="3.5" ry="1.8" />
      </>
    ),
    wedge: <polygon points="4 19 20 19 4 5 4 19" />,
    arch: <path d="M4 20V11a8 8 0 0 1 16 0v9h-5v-8a3 3 0 0 0-6 0v8H4z" />,
    svgFile: (
      <>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <circle cx="10" cy="14" r="2" />
        <path d="M14 16l2-3 2 3" />
      </>
    ),
    textShape: (
      <>
        <path
          d="M9.5 3.5h11v5h-6v5.5"
          strokeWidth={2}
        />
        <path
          d="M14.5 16.5h2v4h-9v-4h2v-8h-6v-5h3"
          strokeWidth={2}
        />
      </>
    ),
    vector: (
      <>
        <path d="M5 19 9 5l10 4-3 10H5Z" />
        <circle cx="5" cy="19" r="1.5" fill="currentColor" stroke="none" />
        <circle cx="9" cy="5" r="1.5" fill="currentColor" stroke="none" />
        <circle cx="19" cy="9" r="1.5" fill="currentColor" stroke="none" />
        <circle cx="16" cy="19" r="1.5" fill="currentColor" stroke="none" />
      </>
    ),
    filePlus: (
      <>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="12" y1="18" x2="12" y2="12" />
        <line x1="9" y1="15" x2="15" y2="15" />
      </>
    ),
    info: (
      <>
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="16" x2="12" y2="12" />
        <line x1="12" y1="8" x2="12.01" y2="8" />
      </>
    ),
    keyboard: (
      <>
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <line x1="6" y1="9" x2="6.01" y2="9" />
        <line x1="10" y1="9" x2="10.01" y2="9" />
        <line x1="14" y1="9" x2="14.01" y2="9" />
        <line x1="18" y1="9" x2="18.01" y2="9" />
        <line x1="6" y1="13" x2="6.01" y2="13" />
        <line x1="18" y1="13" x2="18.01" y2="13" />
        <line x1="9" y1="15" x2="15" y2="15" />
      </>
    ),
    palette: (
      <>
        <path d="M12 3a9 9 0 1 0 0 18h1.2a1.8 1.8 0 0 0 1.3-3.05 1.6 1.6 0 0 1 .35-2.45A1.7 1.7 0 0 0 16 14h1a4 4 0 0 0 4-4 7 7 0 0 0-9-7z" />
        <circle cx="7.5" cy="10" r="1" fill="currentColor" stroke="none" />
        <circle cx="10.5" cy="7.2" r="1" fill="currentColor" stroke="none" />
        <circle cx="14.2" cy="7.5" r="1" fill="currentColor" stroke="none" />
        <circle cx="16.2" cy="11" r="1" fill="currentColor" stroke="none" />
      </>
    ),
    pageLandscape: (
      <>
        <path d="M3 6h14l4 4v8H3V6z" />
        <polyline points="17 6 17 10 21 10" />
      </>
    ),
    pagePortrait: (
      <>
        <path d="M6 3h8l4 4v14H6V3z" />
        <polyline points="14 3 14 7 18 7" />
      </>
    ),
    printer: (
      <>
        <polyline points="6 9 6 2 18 2 18 9" />
        <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
        <rect x="6" y="14" width="12" height="8" />
      </>
    ),
    x: (
      <>
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </>
    ),
  }

  return map[name] ? <svg {...p}>{map[name]}</svg> : null
}

const CHECKER_VIEWBOX = 24
/** Default checker square size on screen when the icon renders at 24px. */
const CHECKER_TILE_PX_AT_24 = 6

/** Same geometry as `solidIcon` by default (r=8); use r=12 to fill a round swatch. */
export function SolidCheckerIcon({
  size = 24,
  radius = 8,
  tilePxAtSize = CHECKER_TILE_PX_AT_24,
}: {
  size?: number
  radius?: number
  /** Override tile size (in px at this `size`) for a coarser or finer grid. */
  tilePxAtSize?: number
}) {
  const patternId = React.useId().replace(/:/g, "")
  const patternSize =
    (tilePxAtSize * CHECKER_VIEWBOX) / Math.max(size, 1)
  const half = patternSize / 2
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${CHECKER_VIEWBOX} ${CHECKER_VIEWBOX}`}
      aria-hidden
      style={{ display: "block" }}
    >
      <defs>
        <pattern
          id={patternId}
          width={patternSize}
          height={patternSize}
          patternUnits="userSpaceOnUse"
        >
          <rect width={patternSize} height={patternSize} fill="#334155" />
          <rect width={half} height={half} fill="#64748B" />
          <rect x={half} y={half} width={half} height={half} fill="#64748B" />
        </pattern>
      </defs>
      <circle
        cx={CHECKER_VIEWBOX / 2}
        cy={CHECKER_VIEWBOX / 2}
        r={radius}
        fill={`url(#${patternId})`}
      />
    </svg>
  )
}

export function SwatchCircle({
  isHole,
  color,
  size = 14,
}: {
  isHole?: boolean
  color: string
  size?: number
}) {
  return (
    <span
      style={{
        position: "relative",
        display: "inline-block",
        width: size,
        height: size,
        borderRadius: 99,
        backgroundColor: isHole ? "rgba(252, 165, 165, 0.22)" : color,
        border: isHole
          ? "1.6px solid #FCA5A5"
          : "1.5px solid rgba(255,255,255,0.68)",
        flexShrink: 0,
        boxSizing: "border-box",
      }}
    >
      {isHole && (
        <span
          style={{
            position: "absolute",
            right: -3.5,
            bottom: -3.5,
            width: 8.5,
            height: 8.5,
            borderRadius: 99,
            backgroundColor: "#EF4444",
            border: "1px solid var(--addhole-bg, #181E26)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <span
            style={{
              width: 4.5,
              height: 1.4,
              backgroundColor: "#FFFFFF",
              borderRadius: 1,
            }}
          />
        </span>
      )}
    </span>
  )
}

export const ObjectMiniature = React.memo(function ObjectMiniature({
  isHole,
  color,
  geometry,
  size = 14,
  showHoleBadge = true,
}: {
  isHole: boolean
  color: string
  geometry: THREE.BufferGeometry
  size?: number
  showHoleBadge?: boolean
}) {
  return (
    <span
      style={{
        position: "relative",
        display: "inline-flex",
        width: size,
        height: size,
        flexShrink: 0,
      }}
    >
      <MeshMiniature
        geometry={geometry}
        color={
          isHole
            ? "#F87171"
            : isGroupColorTransparent(color)
              ? "#94A3B8"
              : color
        }
        size={size}
        rounded={isHole && showHoleBadge}
        isHole={isHole}
      />
      {isHole && showHoleBadge && (
        <span
          style={{
            position: "absolute",
            right: -3.5,
            bottom: -3.5,
            width: 8.5,
            height: 8.5,
            borderRadius: 99,
            backgroundColor: "#EF4444",
            border: "1px solid var(--addhole-bg, #181E26)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <span
            style={{
              width: 4.5,
              height: 1.4,
              backgroundColor: "#FFFFFF",
              borderRadius: 1,
            }}
          />
        </span>
      )}
    </span>
  )
})

let thumbnailRenderer: THREE.WebGLRenderer | null = null
let thumbnailScene: THREE.Scene | null = null
let thumbnailCamera: THREE.OrthographicCamera | null = null
let thumbnailMesh: THREE.Mesh | null = null
let thumbnailMaterial: THREE.MeshStandardMaterial | null = null
let emptyThumbnailGeometry: THREE.BufferGeometry | null = null
let thumbnailRendererSize = 0
const thumbnailCache = new WeakMap<
  THREE.BufferGeometry,
  Map<string, ImageData>
>()
const MAX_THUMBNAIL_VARIANTS_PER_GEOM = 6

const MeshMiniature = React.memo(function MeshMiniature({
  geometry,
  color,
  size,
  rounded,
  isHole = false,
}: {
  geometry: THREE.BufferGeometry
  color: string
  size: number
  rounded: boolean
  isHole?: boolean
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const prevStateRef = React.useRef<{
    geometry: THREE.BufferGeometry
    size: number
    isHole: boolean
  } | null>(null)

  React.useEffect(() => {
    const resolution = Math.max(24, Math.round(size * 2))
    const cacheKey = `${color}|${resolution}|${isHole ? 1 : 0}`
    const prev = prevStateRef.current
    const immediate =
      !prev ||
      prev.geometry !== geometry ||
      prev.size !== size ||
      prev.isHole !== isHole ||
      Boolean(thumbnailCache.get(geometry)?.has(cacheKey))

    const renderThumbnail = () => {
      const canvas = canvasRef.current
      const positions = geometry.getAttribute("position")
      if (!canvas || !positions || positions.count < 3) return

      const context = canvas.getContext("2d")
      if (!context) return

      if (canvas.width !== resolution || canvas.height !== resolution) {
        canvas.width = resolution
        canvas.height = resolution
      } else {
        context.clearRect(0, 0, resolution, resolution)
      }

      const geomCache = thumbnailCache.get(geometry)
      const cached = geomCache?.get(cacheKey)
      if (cached) {
        context.putImageData(cached, 0, 0)
        prevStateRef.current = { geometry, size, isHole }
        return
      }

      if (!geometry.boundingBox) geometry.computeBoundingBox()
      const box = geometry.boundingBox
      if (!box) return
      const maxDimension = Math.max(
        box.max.x - box.min.x,
        box.max.y - box.min.y,
        box.max.z - box.min.z,
        0.001
      )
      if (!thumbnailRenderer) {
        thumbnailRenderer = new THREE.WebGLRenderer({
          alpha: true,
          antialias: true,
          preserveDrawingBuffer: true,
          powerPreference: "low-power",
        })
        thumbnailRenderer.setPixelRatio(1)
        thumbnailRenderer.setClearColor(0x000000, 0)
        thumbnailScene = new THREE.Scene()
        thumbnailCamera = new THREE.OrthographicCamera(
          -0.9,
          0.9,
          0.9,
          -0.9,
          0.1,
          100
        )
        thumbnailCamera.up.set(0, 0, 1)
        thumbnailCamera.position.set(3, -4, 3.5)
        thumbnailCamera.lookAt(0, 0, 0)
        thumbnailScene.add(new THREE.AmbientLight(0xffffff, 1.2))
        const light = new THREE.DirectionalLight(0xffffff, 1.8)
        light.position.set(3, -4, 5)
        thumbnailScene.add(light)
        thumbnailMaterial = new THREE.MeshStandardMaterial({
          roughness: 0.72,
          metalness: 0.02,
          side: THREE.DoubleSide,
          flatShading: true,
        })
        emptyThumbnailGeometry = new THREE.BufferGeometry()
        thumbnailMesh = new THREE.Mesh(emptyThumbnailGeometry, thumbnailMaterial)
        thumbnailScene.add(thumbnailMesh)
      }

      const renderer = thumbnailRenderer
      const scene = thumbnailScene
      const camera = thumbnailCamera
      const mesh = thumbnailMesh
      const material = thumbnailMaterial
      const emptyGeometry = emptyThumbnailGeometry
      if (!renderer || !scene || !camera || !mesh || !material || !emptyGeometry) {
        throw new Error("Mesh miniature renderer did not initialize.")
      }

      const previewGeometry = new THREE.BufferGeometry()
      previewGeometry.setAttribute("position", positions)
      const normals = geometry.getAttribute("normal")
      if (normals) previewGeometry.setAttribute("normal", normals)
      if (geometry.getIndex()) previewGeometry.setIndex(geometry.getIndex())
      if (!normals) previewGeometry.computeVertexNormals()

      mesh.geometry = previewGeometry
      mesh.scale.setScalar(1 / maxDimension)
      mesh.position.set(
        -(box.min.x + box.max.x) / (2 * maxDimension),
        -(box.min.y + box.max.y) / (2 * maxDimension),
        -(box.min.z + box.max.z) / (2 * maxDimension)
      )
      material.color.set(color)
      const wantTransparent = Boolean(isHole)
      if (material.transparent !== wantTransparent) {
        material.transparent = wantTransparent
        material.needsUpdate = true
      }
      material.opacity = wantTransparent ? 0.52 : 1
      material.depthWrite = !wantTransparent
      material.emissive.set(wantTransparent ? "#7F1D1D" : "#000000")
      material.emissiveIntensity = wantTransparent ? 0.12 : 0
      if (thumbnailRendererSize !== resolution) {
        renderer.setSize(resolution, resolution, false)
        thumbnailRendererSize = resolution
      }
      try {
        renderer.render(scene, camera)
        context.drawImage(renderer.domElement, 0, 0, resolution, resolution)
        try {
          const snapshot = context.getImageData(0, 0, resolution, resolution)
          let map = thumbnailCache.get(geometry)
          if (!map) {
            map = new Map()
            thumbnailCache.set(geometry, map)
          }
          if (map.size >= MAX_THUMBNAIL_VARIANTS_PER_GEOM) {
            const oldestKey = map.keys().next().value
            if (oldestKey !== undefined) map.delete(oldestKey)
          }
          map.set(cacheKey, snapshot)
        } catch {
          // Ignore getImageData errors if canvas is tainted
        }
      } finally {
        previewGeometry.dispose()
        mesh.geometry = emptyGeometry
      }
      prevStateRef.current = { geometry, size, isHole }
    }

    if (immediate) {
      renderThumbnail()
      return
    }
    const timer = window.setTimeout(renderThumbnail, 180)
    return () => window.clearTimeout(timer)
  }, [color, geometry, size, isHole])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        display: "block",
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: rounded ? "50%" : undefined,
      }}
    />
  )
})
