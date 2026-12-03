import { blockTones } from '@renderer/shared/ui/blockGeometry'
import { cuboid, patch, type Face, type Point, type Tones } from '../lib/voxelWorld'

// Small isometric dioramas that show what a card says, in the voxel worlds' style: a block of
// ground with a scene on it, on a flat backdrop. Each is a list of boxes painted back to front.

const BASE = 6
const GRASS: Tones = ['#86d06f', '#62a650', '#4c843e']
const SOIL: Tones = ['#86d06f', '#8a6a4a', '#6e523a']
const LEAVES: Tones = ['#5fb35a', '#468a42', '#346b31']
const TRUNK: Tones = ['#a5774c', '#7d5634', '#5f4027']
const WINDOW = '#fff3c4'

interface Drawing {
  faces: Face[]
  /** Short lines on top, for faces and screen text. */
  lines: Array<[Point, Point, string]>
}

/** The ground block every diorama stands on. */
function ground(tones: Tones = SOIL): Face[] {
  return cuboid({ x: 0, y: 0, z: -0.6, w: BASE, d: BASE, h: 0.6 }, tones)
}

function tree(x: number, y: number): Face[] {
  return [
    ...cuboid({ x: x + 0.38, y: y + 0.38, z: 0, w: 0.24, d: 0.24, h: 0.7 }, TRUNK),
    ...cuboid({ x: x + 0.1, y: y + 0.1, z: 0.7, w: 0.8, d: 0.8, h: 0.8 }, LEAVES)
  ]
}

/** A bot in the app's colours with its tick face, standing at (x, y). */
function bot(x: number, y: number, hue: number, height = 0.9): Drawing {
  const { top, left, right, ink } = blockTones(hue, false)
  const faces = cuboid({ x, y, z: 0, w: 0.8, d: 0.8, h: height }, [top, left, right])
  const front = faces[1]!
  const eye = (u: number): [Point, Point, string] => [
    patch(front, [u, 0.3], [u, 0.3], ink).points[0]!,
    patch(front, [u, 0.5], [u, 0.5], ink).points[0]!,
    ink
  ]
  return { faces, lines: [eye(0.32), eye(0.68)] }
}

/** On your computer: a desk by the wall, a screen with a chat on it, a plant and a bot. */
function desk(): Drawing {
  const wall: Tones = ['#f4f1ec', '#e2dcd2', '#cfc7ba']
  const wood: Tones = ['#9a7552', '#7b5c40', '#604731']
  const screen = cuboid({ x: 1.6, y: 0.45, z: 1.2, w: 1.8, d: 0.12, h: 1.15 }, [
    '#3a3a44',
    '#2a2a32',
    '#1d1d24'
  ])
  const glass = patch(screen[1]!, [0.06, 0.08], [0.94, 0.88], '#7fc0ff')
  const lines: Array<[Point, Point, string]> = [0.25, 0.45, 0.65].map((v, n) => [
    patch(glass, [0.12 + (n % 2) * 0.3, v], [0, 0], '').points[0]!,
    patch(glass, [0.6 + (n % 2) * 0.3, v], [0, 0], '').points[0]!,
    '#ffffff'
  ])
  const helper = bot(3.9, 2.7, 9, 1)
  return {
    faces: [
      ...ground(['#e7cf9f', '#c9a676', '#a8875a']),
      ...cuboid({ x: 0, y: -0.25, z: 0, w: BASE, d: 0.25, h: 3.2 }, wall),
      ...cuboid({ x: -0.25, y: 0, z: 0, w: 0.25, d: BASE, h: 3.2 }, wall),
      patch(
        cuboid({ x: 0, y: -0.25, z: 0, w: BASE, d: 0.25, h: 3.2 }, wall)[1]!,
        [0.62, 0.15],
        [0.88, 0.5],
        '#bfe3ff'
      ),
      ...cuboid({ x: 1, y: 0.3, z: 0, w: 0.18, d: 0.18, h: 1.1 }, wood),
      ...cuboid({ x: 3.8, y: 0.3, z: 0, w: 0.18, d: 0.18, h: 1.1 }, wood),
      ...cuboid({ x: 1, y: 1.3, z: 0, w: 0.18, d: 0.18, h: 1.1 }, wood),
      ...cuboid({ x: 3.8, y: 1.3, z: 0, w: 0.18, d: 0.18, h: 1.1 }, wood),
      ...cuboid({ x: 0.9, y: 0.2, z: 1.1, w: 3.2, d: 1.4, h: 0.12 }, wood),
      ...screen,
      glass,
      ...cuboid({ x: 1.8, y: 1.05, z: 1.22, w: 1.4, d: 0.4, h: 0.06 }, [
        '#ececf1',
        '#cfcfd8',
        '#b0b0bc'
      ]),
      ...cuboid({ x: 0.3, y: 3.6, z: 0, w: 0.7, d: 0.7, h: 0.6 }, [
        '#d4825a',
        '#b0643f',
        '#8e4f31'
      ]),
      ...cuboid({ x: 0.25, y: 3.55, z: 0.6, w: 0.8, d: 0.8, h: 0.9 }, LEAVES),
      ...helper.faces
    ],
    lines: [...lines, ...helper.lines]
  }
}

/** At your model provider: a block of towers with their lights on, one per provider. */
function city(): Drawing {
  const towers: Array<{ x: number; y: number; w: number; d: number; h: number; tones: Tones }> = [
    { x: 0.3, y: 0.3, w: 1.6, d: 1.6, h: 4.2, tones: ['#c3c6d6', '#9ea1b4', '#7d8094'] },
    { x: 2.3, y: 0.3, w: 1.4, d: 1.4, h: 3, tones: ['#8fb6e8', '#6c93c9', '#5278a8'] },
    { x: 4.1, y: 0.3, w: 1.5, d: 1.5, h: 5, tones: ['#b9a8f0', '#9585d0', '#7465aa'] },
    { x: 0.3, y: 2.4, w: 1.5, d: 1.5, h: 2.4, tones: ['#7fd0c4', '#5bb0a3', '#438a80'] },
    { x: 4.2, y: 2.3, w: 1.4, d: 1.4, h: 3.4, tones: ['#f0c27f', '#d0a05e', '#a97f45'] }
  ]
  const faces: Face[] = [...ground(['#a3a3ae', '#7c7c88', '#62626e'])]
  for (const t of towers) {
    const body = cuboid({ x: t.x, y: t.y, z: 0, w: t.w, d: t.d, h: t.h }, t.tones)
    faces.push(...body)
    const rows = Math.floor(t.h * 1.4)
    for (const side of [body[1]!, body[2]!]) {
      for (let r = 0; r < rows; r += 1) {
        for (const c of [0.15, 0.45, 0.75]) {
          const v = 0.08 + (r / rows) * 0.88
          faces.push(patch(side, [c, v], [c + 0.14, v + 0.5 / rows], WINDOW))
        }
      }
    }
  }
  faces.push(...tree(2.4, 4.4), ...tree(3.4, 4.6), ...tree(1.2, 4.6))
  return { faces, lines: [] }
}

/** Nowhere else: an empty lot where a Talyx server would stand, and a "none" sign. */
function emptyLot(): Drawing {
  const pad = cuboid({ x: 1.5, y: 1.3, z: 0, w: 2.6, d: 2.6, h: 0.12 }, [
    '#e2e2e8',
    '#c4c4cc',
    '#a6a6b0'
  ])
  const dashes: Face[] = []
  for (let n = 0; n < 6; n += 1) {
    const u = 0.1 + n * 0.14
    dashes.push(
      patch(pad[0]!, [u, 0.08], [u + 0.07, 0.12], '#8a8a96'),
      patch(pad[0]!, [u, 0.88], [u + 0.07, 0.92], '#8a8a96'),
      patch(pad[0]!, [0.08, u], [0.12, u + 0.07], '#8a8a96'),
      patch(pad[0]!, [0.88, u], [0.92, u + 0.07], '#8a8a96')
    )
  }
  const board = cuboid({ x: 4.5, y: 4.1, z: 1, w: 0.9, d: 0.12, h: 0.9 }, [
    '#f6f6f8',
    '#e5484d',
    '#c23a3f'
  ])
  return {
    faces: [
      ...ground(GRASS),
      ...tree(0.3, 0.3),
      ...tree(4.8, 0.4),
      ...pad,
      ...dashes,
      ...tree(0.4, 4.6),
      ...cuboid({ x: 4.9, y: 4.15, z: 0, w: 0.1, d: 0.1, h: 1 }, TRUNK),
      ...board,
      patch(board[1]!, [0.18, 0.42], [0.82, 0.58], '#ffffff')
    ],
    lines: []
  }
}

export const VIGNETTES = { desk, city, emptyLot }
export type VignetteName = keyof typeof VIGNETTES

const pointList = (points: Point[]): string =>
  points.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`).join(' ')

/** A diorama centred in its box, on a flat backdrop colour. */
export function Vignette({
  name,
  backdrop,
  className = '',
  children
}: {
  name: VignetteName
  backdrop: string
  className?: string
  children?: React.ReactNode
}) {
  const { faces, lines } = VIGNETTES[name]()
  const all = faces.flatMap((f) => f.points)
  const xs = all.map(([x]) => x)
  const ys = all.map(([, y]) => y)
  const pad = 30
  const box = [
    Math.min(...xs) - pad,
    Math.min(...ys) - pad,
    Math.max(...xs) - Math.min(...xs) + pad * 2,
    Math.max(...ys) - Math.min(...ys) + pad * 2
  ].map(Math.round)
  return (
    <div
      className={`relative isolate overflow-hidden rounded-2xl ${className}`}
      style={{ background: backdrop }}
    >
      <svg
        aria-hidden="true"
        viewBox={box.join(' ')}
        className="absolute inset-0 -z-10 size-full"
        preserveAspectRatio="xMidYMid meet"
      >
        {faces.map((f, n) => (
          <polygon key={n} points={pointList(f.points)} fill={f.fill} />
        ))}
        {lines.map(([a, b, colour], n) => (
          <line
            key={`l${n}`}
            x1={a[0]}
            y1={a[1]}
            x2={b[0]}
            y2={b[1]}
            stroke={colour}
            strokeWidth={5}
            strokeLinecap="round"
          />
        ))}
      </svg>
      {children}
    </div>
  )
}
