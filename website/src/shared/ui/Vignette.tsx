import { blockTones } from '@renderer/shared/ui/blockGeometry'
import { cuboid, night, patch, type Face, type Point, type Tones } from '../lib/voxelWorld'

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

/** A lettering stroke on a face, from (u0, v0) to (u1, v1). */
function stroke(face: Face, from: Point, to: Point, colour: string): [Point, Point, string] {
  return [
    patch(face, from, from, colour).points[0]!,
    patch(face, to, to, colour).points[0]!,
    colour
  ]
}

/** Download it: a laptop with a download arrow on its screen and the parcel it came in. */
function download(): Drawing {
  const base = cuboid({ x: 1.2, y: 2.2, z: 0, w: 2.8, d: 1.8, h: 0.15 }, [
    '#d8d8e0',
    '#b8b8c4',
    '#9a9aa8'
  ])
  const lid = cuboid({ x: 1.2, y: 2, z: 0.15, w: 2.8, d: 0.15, h: 1.9 }, [
    '#cfcfd8',
    '#b0b0bc',
    '#90909e'
  ])
  const glass = patch(lid[1]!, [0.06, 0.07], [0.94, 0.9], '#6fb7ff')
  return {
    faces: [
      ...ground(GRASS),
      ...tree(0.3, 0.3),
      ...lid,
      glass,
      patch(glass, [0.44, 0.15], [0.56, 0.55], '#ffffff'),
      ...base,
      patch(base[0]!, [0.15, 0.25], [0.85, 0.7], '#a9a9b6'),
      ...cuboid({ x: 4.4, y: 3.4, z: 0, w: 1.2, d: 1.2, h: 1 }, ['#e8c48c', '#c9a06a', '#a7824f']),
      ...tree(4.7, 0.6)
    ],
    lines: [
      stroke(glass, [0.32, 0.5], [0.5, 0.75], '#ffffff'),
      stroke(glass, [0.68, 0.5], [0.5, 0.75], '#ffffff')
    ]
  }
}

/** Let setup install the engine: the engine on a workshop floor, a bot fitting it. */
function engine(): Drawing {
  const steel: Tones = ['#b7bccb', '#9298ab', '#737a8f']
  const block = cuboid({ x: 1.3, y: 1.3, z: 0, w: 2.6, d: 2, h: 1.6 }, steel)
  const helper = bot(4.4, 3.8, 9)
  return {
    faces: [
      ...ground(['#d4d4dc', '#a3a3ae', '#84848f']),
      ...cuboid({ x: 1.6, y: 1.5, z: 1.6, w: 0.5, d: 0.5, h: 1.4 }, steel),
      ...cuboid({ x: 2.6, y: 1.5, z: 1.6, w: 0.5, d: 0.5, h: 1 }, steel),
      ...block,
      patch(block[1]!, [0.1, 0.2], [0.9, 0.35], '#5c6276'),
      patch(block[1]!, [0.1, 0.5], [0.9, 0.65], '#5c6276'),
      patch(block[2]!, [0.2, 0.25], [0.8, 0.75], '#62d39a'),
      ...cuboid({ x: 0.5, y: 4.2, z: 0, w: 1.4, d: 0.9, h: 0.7 }, [
        '#e5484d',
        '#c23a3f',
        '#9e2f33'
      ]),
      ...helper.faces
    ],
    lines: helper.lines
  }
}

/** Add a model: a key on a pedestal, the way an API key opens a provider. */
function key(): Drawing {
  const gold: Tones = ['#ffd66b', '#e0b345', '#b98f2f']
  return {
    faces: [
      ...ground(GRASS),
      ...tree(0.3, 4.6),
      ...cuboid({ x: 2, y: 2, z: 0, w: 2, d: 2, h: 0.8 }, ['#e2e2e8', '#c4c4cc', '#a6a6b0']),
      ...cuboid({ x: 2.9, y: 2.9, z: 0.8, w: 0.2, d: 0.2, h: 2.2 }, gold),
      ...cuboid({ x: 3.1, y: 2.9, z: 1.1, w: 0.5, d: 0.2, h: 0.25 }, gold),
      ...cuboid({ x: 3.1, y: 2.9, z: 1.6, w: 0.35, d: 0.2, h: 0.25 }, gold),
      ...cuboid({ x: 2.5, y: 2.9, z: 3, w: 1, d: 0.2, h: 0.25 }, gold),
      ...cuboid({ x: 2.5, y: 2.9, z: 3.25, w: 0.25, d: 0.2, h: 0.7 }, gold),
      ...cuboid({ x: 3.25, y: 2.9, z: 3.25, w: 0.25, d: 0.2, h: 0.7 }, gold),
      ...cuboid({ x: 2.5, y: 2.9, z: 3.95, w: 1, d: 0.2, h: 0.25 }, gold),
      ...tree(4.8, 0.4)
    ],
    lines: []
  }
}

/** Make your first bot: a new bot on a pedestal, with a plus floating over it. */
function firstBot(): Drawing {
  const plus: Tones = ['#62d39a', '#3fb47b', '#2e8f60']
  const fresh = bot(2.6, 2.6, 4, 1.2)
  const lift = (faces: Face[], dz: number): Face[] =>
    faces.map((f) => ({ ...f, points: f.points.map(([x, y]) => [x, y - dz * 40] as Point) }))
  const raised = lift(fresh.faces, 0.8)
  const rlines = fresh.lines.map(
    ([a, b, c]) => [[a[0], a[1] - 32], [b[0], b[1] - 32], c] as [Point, Point, string]
  )
  return {
    faces: [
      ...ground(GRASS),
      ...tree(0.3, 0.3),
      ...cuboid({ x: 2.2, y: 2.2, z: 0, w: 1.6, d: 1.6, h: 0.8 }, [
        '#e2e2e8',
        '#c4c4cc',
        '#a6a6b0'
      ]),
      ...raised,
      ...cuboid({ x: 4.3, y: 1.2, z: 2.6, w: 1, d: 0.3, h: 0.3 }, plus),
      ...cuboid({ x: 4.65, y: 1.2, z: 2.25, w: 0.3, d: 0.3, h: 1 }, plus),
      ...tree(0.5, 4.5)
    ],
    lines: rlines
  }
}

/** You stay in charge: a barrier across the road, a bot waiting at it for your yes. */
function gate(): Drawing {
  const waiting = bot(1.2, 3.3, 7)
  return {
    faces: [
      ...ground(GRASS),
      ...cuboid({ x: 0, y: 2.6, z: 0, w: BASE, d: 1.6, h: 0.05 }, [
        '#a3a3ae',
        '#7c7c88',
        '#62626e'
      ]),
      ...tree(0.4, 0.4),
      ...cuboid({ x: 3, y: 2.2, z: 0, w: 0.4, d: 0.4, h: 1.2 }, ['#e2e2e8', '#c4c4cc', '#a6a6b0']),
      ...cuboid({ x: 3.1, y: 2.6, z: 1, w: 0.2, d: 2.6, h: 0.2 }, [
        '#ffffff',
        '#e5484d',
        '#c23a3f'
      ]),
      ...waiting.faces,
      ...tree(4.6, 0.6)
    ],
    lines: waiting.lines
  }
}

/** Routines: a clock tower that runs the jobs on time. */
function clockTower(): Drawing {
  const stone: Tones = ['#e6d9c3', '#c9b89c', '#a8977b']
  const tower = cuboid({ x: 2.2, y: 2.2, z: 0, w: 1.6, d: 1.6, h: 3.6 }, stone)
  const face = patch(tower[1]!, [0.18, 0.12], [0.82, 0.45], '#ffffff')
  return {
    faces: [
      ...ground(GRASS),
      ...tree(0.4, 0.5),
      ...tower,
      ...cuboid({ x: 2.1, y: 2.1, z: 3.6, w: 1.8, d: 1.8, h: 0.5 }, [
        '#9585d0',
        '#7465aa',
        '#5c5089'
      ]),
      face,
      ...tree(4.4, 4.2),
      ...tree(0.6, 4.3)
    ],
    lines: [
      stroke(face, [0.5, 0.5], [0.5, 0.2], '#3a3a44'),
      stroke(face, [0.5, 0.5], [0.75, 0.55], '#3a3a44')
    ]
  }
}

/** Memories: a bookshelf of what the bot has learned. */
function shelf(): Drawing {
  const wood: Tones = ['#b08660', '#8d6847', '#6e5036']
  const body = cuboid({ x: 1.2, y: 2.4, z: 0, w: 3.6, d: 1, h: 3 }, wood)
  const books = ['#e5484d', '#4f9be6', '#ffd66b', '#62d39a', '#9585d0', '#f08a5d']
  const faces: Face[] = [...ground(['#e7cf9f', '#c9a676', '#a8875a']), ...body]
  for (const row of [0.08, 0.4, 0.72]) {
    for (let n = 0; n < 6; n += 1) {
      const u = 0.06 + n * 0.15
      faces.push(
        patch(body[1]!, [u, row], [u + 0.11, row + 0.24], books[((n + row * 10) % 6) | 0]!)
      )
    }
  }
  const reader = bot(4.6, 4.4, 9)
  return { faces: [...faces, ...reader.faces], lines: reader.lines }
}

/** Group rooms: bots around one table. */
function meeting(): Drawing {
  const sitters = [bot(1, 2.6, 9), bot(2.6, 1, 7), bot(4.2, 2.6, 1), bot(2.6, 4.2, 4)]
  return {
    faces: [
      ...ground(['#e7cf9f', '#c9a676', '#a8875a']),
      ...sitters[1]!.faces,
      ...sitters[0]!.faces,
      ...cuboid({ x: 2, y: 2, z: 0, w: 2, d: 2, h: 0.7 }, ['#ffffff', '#d9d9e0', '#b9b9c4']),
      ...sitters[2]!.faces,
      ...sitters[3]!.faces
    ],
    lines: sitters.flatMap((b) => b.lines)
  }
}

/** Workflows: a factory with goods on a belt. */
function factory(): Drawing {
  const brick: Tones = ['#f0a27f', '#d07f5c', '#a96445']
  const hall = cuboid({ x: 0.6, y: 0.6, z: 0, w: 3.2, d: 2.4, h: 2 }, brick)
  const faces: Face[] = [...ground(['#a3a3ae', '#7c7c88', '#62626e'])]
  faces.push(
    ...cuboid({ x: 3, y: 0.8, z: 0, w: 0.6, d: 0.6, h: 3.8 }, ['#c3c6d6', '#9ea1b4', '#7d8094'])
  )
  faces.push(...hall)
  for (const u of [0.1, 0.4, 0.7]) faces.push(patch(hall[1]!, [u, 0.25], [u + 0.18, 0.55], WINDOW))
  faces.push(
    ...cuboid({ x: 0.6, y: 3.6, z: 0, w: 4.8, d: 0.8, h: 0.4 }, ['#5c6276', '#474c5e', '#363a48'])
  )
  for (const x of [1, 2.4, 3.8]) {
    faces.push(
      ...cuboid({ x, y: 3.7, z: 0.4, w: 0.6, d: 0.6, h: 0.5 }, ['#e8c48c', '#c9a06a', '#a7824f'])
    )
  }
  return { faces, lines: [] }
}

export const VIGNETTES = {
  desk,
  city,
  emptyLot,
  download,
  engine,
  key,
  firstBot,
  gate,
  clockTower,
  shelf,
  meeting,
  factory
}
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
      className={`night-backdrop relative isolate overflow-hidden rounded-2xl ${className}`}
      style={{ '--day': backdrop, '--night': night(backdrop) } as React.CSSProperties}
    >
      <svg
        aria-hidden="true"
        viewBox={box.join(' ')}
        className="night-paint absolute inset-0 -z-10 size-full"
        preserveAspectRatio="xMidYMid meet"
      >
        {faces.map((f, n) => (
          <polygon
            key={n}
            points={pointList(f.points)}
            fill={f.fill}
            style={{ '--night': night(f.fill) } as React.CSSProperties}
          />
        ))}
        {lines.map(([a, b, colour], n) => (
          <line
            key={`l${n}`}
            x1={a[0]}
            y1={a[1]}
            x2={b[0]}
            y2={b[1]}
            stroke={colour}
            style={{ '--night': night(colour) } as React.CSSProperties}
            strokeWidth={5}
            strokeLinecap="round"
          />
        ))}
      </svg>
      {children}
    </div>
  )
}
