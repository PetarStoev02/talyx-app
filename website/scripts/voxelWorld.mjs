// Draws public/voxel-world.svg: the site's backdrop, an isometric voxel island with a few block
// bots on it, in flat colours (no gradients). Deterministic, so a rerun gives the same file.
// Run: node scripts/voxelWorld.mjs
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const WIDTH = 2400
const HEIGHT = 1350
const TILES = 40
const TILE = 96
const STEP = 22
const ORIGIN = { x: WIDTH / 2, y: 40 }
const SKY = '#15131f'

// Each band is the top, left and right face of a column, lightest on top.
const BANDS = [
  { upTo: 0, faces: ['#4f8fe0', '#3a6fb8', '#2c5590'] },
  { upTo: 1, faces: ['#e9d9a6', '#c9b47c', '#a8935e'] },
  { upTo: 4, faces: ['#7fc46a', '#5c9a4c', '#47783b'] },
  { upTo: 6, faces: ['#5aa05a', '#457c45', '#355f35'] },
  { upTo: 9, faces: ['#9a94a8', '#787286', '#5c576a'] },
  { upTo: Infinity, faces: ['#f1f0f6', '#c9c7d6', '#a5a2b6'] }
]

// The app's block hues (blockGeometry.ts), for the bots standing on the land.
const BOT_HUES = [20, 80, 170, 230, 260, 310]

function heightAt(i, j) {
  const u = i / TILES - 0.5
  const v = j / TILES - 0.5
  const island = 1 - Math.min(1, Math.hypot(u, v) * 1.9)
  const ripple =
    Math.sin(i * 0.55) * Math.cos(j * 0.43) * 1.6 + Math.sin((i + j) * 0.31) * 1.2 + 1.4
  return Math.max(0, Math.round(island * 9 + ripple * island * 1.6 - 1.2))
}

function point(i, j, h) {
  const x = ORIGIN.x + ((i - j) * TILE) / 2
  const y = ORIGIN.y + ((i + j) * TILE) / 4 - h * STEP
  return [Math.round(x), Math.round(y)]
}

const poly = (points, fill) =>
  `<polygon points="${points.map((p) => p.join(',')).join(' ')}" fill="${fill}"/>`

function facesOf(h) {
  return BANDS.find((band) => h <= band.upTo).faces
}

function column(i, j, h, frontLeft, frontRight) {
  const [top, left, right] = facesOf(h)
  const a = point(i, j, h)
  const b = point(i + 1, j, h)
  const c = point(i + 1, j + 1, h)
  const d = point(i, j + 1, h)
  const shapes = [poly([a, b, c, d], top)]
  if (h > frontLeft)
    shapes.push(poly([d, c, point(i + 1, j + 1, frontLeft), point(i, j + 1, frontLeft)], left))
  if (h > frontRight)
    shapes.push(poly([c, b, point(i + 1, j, frontRight), point(i + 1, j + 1, frontRight)], right))
  return shapes.join('')
}

function bot(i, j, h, hue) {
  const size = 0.62
  const lift = 2.2
  const k = (1 - size) / 2
  const at = (di, dj, dh) => point(i + k + di * size, j + k + dj * size, h + dh)
  const top = [at(0, 0, lift), at(1, 0, lift), at(1, 1, lift), at(0, 1, lift)]
  const left = [at(0, 1, lift), at(1, 1, lift), at(1, 1, 0), at(0, 1, 0)]
  const right = [at(1, 1, lift), at(1, 0, lift), at(1, 0, 0), at(1, 1, 0)]
  const [ex, ey] = at(0.5, 1, lift * 0.62)
  return (
    poly(top, `hsl(${hue} 70% 72%)`) +
    poly(left, `hsl(${hue} 55% 52%)`) +
    poly(right, `hsl(${hue} 55% 40%)`) +
    `<rect x="${ex - 14}" y="${ey - 9}" width="5" height="14" fill="#15131f"/>` +
    `<rect x="${ex + 9}" y="${ey - 4}" width="5" height="14" fill="#15131f"/>`
  )
}

const heights = Array.from({ length: TILES }, (_, i) =>
  Array.from({ length: TILES }, (_, j) => heightAt(i, j))
)
const at = (i, j) => (i < TILES && j < TILES ? heights[i][j] : -3)
const botSpots = [
  [14, 16],
  [22, 13],
  [17, 23],
  [26, 21],
  [12, 22],
  [21, 27]
]

let shapes = ''
for (let sum = 0; sum <= 2 * (TILES - 1); sum += 1) {
  for (let i = 0; i < TILES; i += 1) {
    const j = sum - i
    if (j < 0 || j >= TILES) continue
    const h = heights[i][j]
    shapes += column(i, j, h, at(i, j + 1), at(i + 1, j))
    const spot = botSpots.findIndex(([bi, bj]) => bi === i && bj === j)
    if (spot >= 0 && h > 1) shapes += bot(i, j, h, BOT_HUES[spot])
  }
}

// Pixel stars, kept to the sky above the island's far corner.
let stars = ''
let seed = 11
const random = () => (seed = (seed * 9301 + 49297) % 233280) / 233280
for (let n = 0; n < 70; n += 1) {
  const x = Math.round(random() * WIDTH)
  const y = Math.round(random() * 600)
  if (y > ORIGIN.y - 60 + Math.abs(x - ORIGIN.x) / 2) continue
  const size = random() > 0.85 ? 8 : 4
  stars += `<rect x="${x}" y="${y}" width="${size}" height="${size}" fill="#f1f0f6" opacity="${random() > 0.5 ? 0.9 : 0.45}"/>`
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}"><rect width="${WIDTH}" height="${HEIGHT}" fill="${SKY}"/>${stars}${shapes}</svg>\n`
writeFileSync(fileURLToPath(new URL('../public/voxel-world.svg', import.meta.url)), svg)
