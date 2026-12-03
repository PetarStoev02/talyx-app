// The site's voxel worlds: endless isometric terrain seen from above, in flat colours. Pure and
// deterministic, so the drawn files (scripts/drawWorld.ts) and the live scene agree.

export const VIEW_WIDTH = 2400
export const VIEW_HEIGHT = 1350

const HALF_W = 48
const HALF_H = 24
/** How tall one block is on screen. */
const STEP = 40
const ORIGIN = { x: VIEW_WIDTH / 2, y: -160 }

export type Point = [number, number]
export type Tones = [top: string, left: string, right: string]
export interface Face {
  points: Point[]
  fill: string
}

interface Palette {
  grass: Tones
  grassDark: Tones
  sand: Tones
  stone: Tones
  snow: Tones
  water: string
  waterLight: string
  trunk: Tones
  leaves: Tones
}

export interface Biome {
  seed: number
  /** Tiles per noise cell: bigger is smoother land. */
  scale: number
  /** How many blocks tall the land runs. */
  levels: number
  /** Columns at or below this height are water. */
  water: number
  stone: number
  snow: number
  /** The share of grass tiles with a tree. */
  trees: number
  palette: Palette
}

const GREEN: Palette = {
  grass: ['#86d06f', '#62a650', '#4c843e'],
  grassDark: ['#72bf5f', '#559546', '#417336'],
  sand: ['#eedca8', '#cdb882', '#ab9763'],
  stone: ['#a19cae', '#7d788b', '#615c6f'],
  snow: ['#f4f3f8', '#cfcddb', '#aba8bb'],
  water: '#4f9be6',
  waterLight: '#69adf0',
  trunk: ['#a5774c', '#7d5634', '#5f4027'],
  leaves: ['#4fa453', '#3a8040', '#2c6331']
}

export const SCENES = {
  meadow: {
    seed: 11,
    scale: 9,
    levels: 6,
    water: 1,
    stone: 5,
    snow: 6,
    trees: 0.06,
    palette: GREEN
  },
  forest: {
    seed: 23,
    scale: 8,
    levels: 6,
    water: 0,
    stone: 6,
    snow: 7,
    trees: 0.2,
    palette: { ...GREEN, grass: GREEN.grassDark, leaves: ['#3f9447', '#2f7337', '#245a2b'] }
  },
  lakes: {
    seed: 37,
    scale: 10,
    levels: 5,
    water: 2,
    stone: 5,
    snow: 6,
    trees: 0.08,
    palette: GREEN
  },
  highlands: {
    seed: 41,
    scale: 7,
    levels: 9,
    water: 1,
    stone: 5,
    snow: 7,
    trees: 0.04,
    palette: GREEN
  },
  dunes: {
    seed: 53,
    scale: 11,
    levels: 5,
    water: 0,
    stone: 5,
    snow: 9,
    trees: 0.015,
    palette: {
      ...GREEN,
      grass: ['#f0d79b', '#cdb174', '#a98f58'],
      grassDark: ['#e8cd8c', '#c5a86a', '#a1874f'],
      sand: ['#f6e3b4', '#d6c08a', '#b49f6c'],
      stone: ['#c99a6c', '#a47952', '#815e3f'],
      leaves: ['#6fae5a', '#548c44', '#416d35']
    }
  },
  home: { seed: 67, scale: 9, levels: 5, water: 1, stone: 5, snow: 6, trees: 0.05, palette: GREEN }
} satisfies Record<string, Biome>

export type SceneName = keyof typeof SCENES

/** A number in 0..1 that is always the same for the same tile and seed. */
export function hash(i: number, j: number, seed: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 2246822519)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t)
}

function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const u = smooth(x - xi)
  const v = smooth(y - yi)
  const a = hash(xi, yi, seed)
  const b = hash(xi + 1, yi, seed)
  const c = hash(xi, yi + 1, seed)
  const d = hash(xi + 1, yi + 1, seed)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

/** How many blocks tall the land is at a tile. */
export function heightAt(biome: Biome, i: number, j: number): number {
  const { scale, seed, levels } = biome
  const n =
    valueNoise(i / scale, j / scale, seed) * 0.62 +
    valueNoise(i / (scale / 2), j / (scale / 2), seed + 1) * 0.28 +
    valueNoise(i / (scale / 4), j / (scale / 4), seed + 2) * 0.1
  return Math.floor(n * (levels + 1))
}

export function isWater(biome: Biome, i: number, j: number): boolean {
  return heightAt(biome, i, j) <= biome.water
}

/** The height a bot or tree stands at: the land, or the water's surface. */
export function surfaceAt(biome: Biome, i: number, j: number): number {
  return Math.max(heightAt(biome, i, j), biome.water)
}

export function hasTree(biome: Biome, i: number, j: number): boolean {
  const h = heightAt(biome, i, j)
  return h > biome.water + 1 && h < biome.stone && hash(i, j, biome.seed + 7) < biome.trees
}

export function project(i: number, j: number, z: number): Point {
  return [ORIGIN.x + (i - j) * HALF_W, ORIGIN.y + (i + j) * HALF_H - z * STEP]
}

/** Every tile the view can show, back row first, as [i, j]. */
export function visibleRows(): Array<Array<[number, number]>> {
  const rows: Array<Array<[number, number]>> = []
  const dMax = Math.ceil(VIEW_WIDTH / 2 / HALF_W) + 2
  const rMin = Math.floor(-ORIGIN.y / HALF_H) - 2
  const rMax = Math.ceil((VIEW_HEIGHT - ORIGIN.y + 12 * STEP) / HALF_H) + 2
  for (let r = rMin; r <= rMax; r += 1) {
    const row: Array<[number, number]> = []
    for (let d = -dMax; d <= dMax; d += 1) {
      if ((r + d) % 2 !== 0) continue
      row.push([(r + d) / 2, (r - d) / 2])
    }
    rows.push(row)
  }
  return rows
}

/**
 * A box of blocks from `z` up `height`, `size` of a tile wide and centred on it: its top, its
 * front-left face and its front-right face.
 */
export function boxFaces(
  box: { i: number; j: number; z: number; height: number; size: number },
  tones: Tones
): Face[] {
  const { i, j, z, height, size } = box
  const o = (1 - size) / 2
  const a = i + o
  const b = j + o
  const top = z + height
  return [
    {
      points: [
        project(a, b, top),
        project(a + size, b, top),
        project(a + size, b + size, top),
        project(a, b + size, top)
      ],
      fill: tones[0]
    },
    {
      points: [
        project(a, b + size, top),
        project(a + size, b + size, top),
        project(a + size, b + size, z),
        project(a, b + size, z)
      ],
      fill: tones[1]
    },
    {
      points: [
        project(a + size, b + size, top),
        project(a + size, b, top),
        project(a + size, b, z),
        project(a + size, b + size, z)
      ],
      fill: tones[2]
    }
  ]
}

function tonesFor(biome: Biome, i: number, j: number, h: number): Tones {
  const { palette } = biome
  if (h >= biome.snow) return palette.snow
  if (h >= biome.stone) return palette.stone
  if (h === biome.water + 1) return palette.sand
  return hash(i, j, biome.seed + 3) < 0.35 ? palette.grassDark : palette.grass
}

/** A tile's own faces: the land column (down to its front neighbours) or the water, and a tree. */
export function tileFaces(biome: Biome, i: number, j: number): Face[] {
  const h = heightAt(biome, i, j)
  if (h <= biome.water) {
    const z = biome.water
    const fill = hash(i, j, biome.seed + 5) < 0.12 ? biome.palette.waterLight : biome.palette.water
    return [
      {
        points: [
          project(i, j, z),
          project(i + 1, j, z),
          project(i + 1, j + 1, z),
          project(i, j + 1, z)
        ],
        fill
      }
    ]
  }
  const [top, left, right] = tonesFor(biome, i, j, h)
  const frontLeft = surfaceAt(biome, i, j + 1)
  const frontRight = surfaceAt(biome, i + 1, j)
  const faces: Face[] = [
    {
      points: [
        project(i, j, h),
        project(i + 1, j, h),
        project(i + 1, j + 1, h),
        project(i, j + 1, h)
      ],
      fill: top
    }
  ]
  if (h > frontLeft)
    faces.push({
      points: [
        project(i, j + 1, h),
        project(i + 1, j + 1, h),
        project(i + 1, j + 1, frontLeft),
        project(i, j + 1, frontLeft)
      ],
      fill: left
    })
  if (h > frontRight)
    faces.push({
      points: [
        project(i + 1, j + 1, h),
        project(i + 1, j, h),
        project(i + 1, j, frontRight),
        project(i + 1, j + 1, frontRight)
      ],
      fill: right
    })
  if (hasTree(biome, i, j)) {
    faces.push(...boxFaces({ i, j, z: h, height: 0.8, size: 0.26 }, biome.palette.trunk))
    faces.push(...boxFaces({ i, j, z: h + 0.8, height: 1, size: 0.86 }, biome.palette.leaves))
  }
  return faces
}

const pointList = (points: Point[]): string =>
  points.map(([x, y]) => `${Math.round(x)} ${Math.round(y)}`).join(' ')

/** Lights that stay lit at night: lit panes, screens and white signs. */
const GLOWS = new Set(['#fff3c4', '#7fc0ff', '#ffffff'])

/** A colour as moonlight shows it, for the dark theme: darker and bluer. Lights stay as they are. */
export function night(colour: string): string {
  if (GLOWS.has(colour) || !/^#[0-9a-f]{6}$/i.test(colour)) return colour
  const [r, g, b] = [1, 3, 5].map((n) => parseInt(colour.slice(n, n + 2), 16)) as [
    number,
    number,
    number
  ]
  const hex = (v: number): string => Math.round(Math.min(255, v)).toString(16).padStart(2, '0')
  return `#${hex(r * 0.3 + 8)}${hex(g * 0.37 + 12)}${hex(b * 0.54 + 30)}`
}

/**
 * The whole view as an SVG file. Tiles in one row never overlap, so each row's faces are merged
 * into one path per colour and the rows are painted back to front.
 */
export function sceneSvg(biome: Biome, paint: (colour: string) => string = (c) => c): string {
  let body = ''
  for (const row of visibleRows()) {
    const byFill = new Map<string, string>()
    for (const [i, j] of row) {
      for (const { points, fill } of tileFaces(biome, i, j)) {
        byFill.set(fill, `${byFill.get(fill) ?? ''}M${pointList(points)}Z`)
      }
    }
    for (const [fill, d] of byFill) body += `<path fill="${paint(fill)}" d="${d}"/>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}" width="${VIEW_WIDTH}" height="${VIEW_HEIGHT}">${body}</svg>\n`
}

/** A box `w` × `d` tiles and `h` blocks tall from tile (x, y) at height z: its top, left and right faces. */
export function cuboid(
  box: { x: number; y: number; z: number; w: number; d: number; h: number },
  tones: Tones
): Face[] {
  const { x, y, z, w, d, h } = box
  const t = z + h
  return [
    {
      points: [
        project(x, y, t),
        project(x + w, y, t),
        project(x + w, y + d, t),
        project(x, y + d, t)
      ],
      fill: tones[0]
    },
    {
      points: [
        project(x, y + d, t),
        project(x + w, y + d, t),
        project(x + w, y + d, z),
        project(x, y + d, z)
      ],
      fill: tones[1]
    },
    {
      points: [
        project(x + w, y + d, t),
        project(x + w, y, t),
        project(x + w, y, z),
        project(x + w, y + d, z)
      ],
      fill: tones[2]
    }
  ]
}

/** A patch of a face, from (u0, v0) to (u1, v1) across and down it, for lit panes and screens. */
export function patch(face: Face, from: Point, to: Point, fill: string): Face {
  const [tl, tr, br, bl] = face.points as [Point, Point, Point, Point]
  const at = (u: number, v: number): Point => {
    const top: Point = [tl[0] + (tr[0] - tl[0]) * u, tl[1] + (tr[1] - tl[1]) * u]
    const bottom: Point = [bl[0] + (br[0] - bl[0]) * u, bl[1] + (br[1] - bl[1]) * u]
    return [top[0] + (bottom[0] - top[0]) * v, top[1] + (bottom[1] - top[1]) * v]
  }
  return {
    points: [at(from[0], from[1]), at(to[0], from[1]), at(to[0], to[1]), at(from[0], to[1])],
    fill
  }
}
