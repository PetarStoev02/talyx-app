// The site's backdrop world: an isometric voxel island in a flat sea, in flat colours. Pure and
// deterministic, so the drawn file (scripts/drawWorld.ts) and the bots standing on it agree.

export const WORLD_WIDTH = 2400
export const WORLD_HEIGHT = 1350
/** The straight line where the sea meets the sky. */
export const HORIZON = 300

const TILES = 40
const TILE = 96
const STEP = 22
const ORIGIN = { x: WORLD_WIDTH / 2, y: HORIZON + 10 }

export type Point = [number, number]

// Each band is the top, left and right face of a column, lightest on top.
const BANDS = [
  { upTo: 0, faces: ['#4f8fe0', '#3a6fb8', '#2c5590'] },
  { upTo: 1, faces: ['#e9d9a6', '#c9b47c', '#a8935e'] },
  { upTo: 4, faces: ['#7fc46a', '#5c9a4c', '#47783b'] },
  { upTo: 6, faces: ['#5aa05a', '#457c45', '#355f35'] },
  { upTo: 9, faces: ['#9a94a8', '#787286', '#5c576a'] },
  { upTo: Infinity, faces: ['#f1f0f6', '#c9c7d6', '#a5a2b6'] }
]
const SEA = '#4f8fe0'

/** How many blocks tall the column at a tile is; 0 is the sea. */
export function heightAt(i: number, j: number): number {
  if (i < 0 || j < 0 || i >= TILES || j >= TILES) return 0
  const u = i / TILES - 0.5
  const v = j / TILES - 0.5
  const island = 1 - Math.min(1, Math.hypot(u, v) * 1.35)
  const ripple =
    Math.sin(i * 0.55) * Math.cos(j * 0.43) * 1.6 + Math.sin((i + j) * 0.31) * 1.2 + 1.4
  return Math.max(0, Math.round(island * 9 + ripple * island * 1.6 - 1.2))
}

function project(i: number, j: number, h: number): Point {
  return [ORIGIN.x + ((i - j) * TILE) / 2, ORIGIN.y + ((i + j) * TILE) / 4 - h * STEP]
}

/** The middle of a tile's top face, where a bot stands. */
export function tileTop(i: number, j: number): Point {
  return project(i + 0.5, j + 0.5, heightAt(i, j))
}

/** The land tiles next to a tile that a bot can step onto: no sea, no cliff. */
export function stepsFrom(i: number, j: number): Array<[number, number]> {
  const here = heightAt(i, j)
  return (
    [
      [i + 1, j],
      [i - 1, j],
      [i, j + 1],
      [i, j - 1]
    ] as Array<[number, number]>
  ).filter(([a, b]) => {
    const there = heightAt(a, b)
    return there >= 1 && Math.abs(there - here) <= 2
  })
}

const polygon = (points: Point[], fill: string): string =>
  `<polygon points="${points.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`).join(' ')}" fill="${fill}"/>`

function column(i: number, j: number): string {
  const h = heightAt(i, j)
  const faces = BANDS.find((band) => h <= band.upTo)?.faces ?? BANDS[0]!.faces
  const [top, left, right] = faces as [string, string, string]
  const frontLeft = heightAt(i, j + 1)
  const frontRight = heightAt(i + 1, j)
  const a = project(i, j, h)
  const b = project(i + 1, j, h)
  const c = project(i + 1, j + 1, h)
  const d = project(i, j + 1, h)
  let out = h === 0 ? '' : polygon([a, b, c, d], top)
  if (h > frontLeft)
    out += polygon([d, c, project(i + 1, j + 1, frontLeft), project(i, j + 1, frontLeft)], left)
  if (h > frontRight)
    out += polygon([c, b, project(i + 1, j, frontRight), project(i + 1, j + 1, frontRight)], right)
  return out
}

/** The island over a flat sea that runs from the horizon down; the sky is left transparent. */
export function worldSvg(): string {
  let shapes = `<rect y="${HORIZON}" width="${WORLD_WIDTH}" height="${WORLD_HEIGHT - HORIZON}" fill="${SEA}"/>`
  for (let sum = 0; sum <= 2 * (TILES - 1); sum += 1) {
    for (let i = 0; i < TILES; i += 1) {
      const j = sum - i
      if (j >= 0 && j < TILES) shapes += column(i, j)
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WORLD_WIDTH} ${WORLD_HEIGHT}" width="${WORLD_WIDTH}" height="${WORLD_HEIGHT}">${shapes}</svg>\n`
}
