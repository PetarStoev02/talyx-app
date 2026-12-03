import { useEffect, useRef } from 'react'
import type { BlockShape } from '@contract/moduleHost'
import { blockTones } from '@renderer/shared/ui/blockGeometry'
import {
  boxFaces,
  hasTree,
  isWater,
  night,
  project,
  SCENES,
  surfaceAt,
  tileFaces,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  visibleRows,
  type Face,
  type Point,
  type Tones
} from '../../shared/lib/voxelWorld'
import { World } from '../../shared/ui/World'

// The closing scene: the "home" world drawn live on a canvas, with bots standing on its blocks.
// Click a bot to pick it, then click the ground: it walks there around water, trees and cliffs.
// Left alone, the bots wander. The drawn file of the same world shows until the canvas is ready.

const BIOME = SCENES.home
type Tile = [number, number]

interface Look {
  shape: BlockShape | 'talyx'
  hue: number
}

/** Each shape's height and width as a share of a block. */
const BODY: Record<BlockShape | 'talyx', { height: number; size: number }> = {
  talyx: { height: 0.9, size: 0.8 },
  cube: { height: 0.68, size: 0.68 },
  tall: { height: 1.15, size: 0.58 },
  slab: { height: 0.42, size: 0.84 },
  stair: { height: 0.8, size: 0.7 },
  twin: { height: 0.55, size: 0.78 },
  tower: { height: 1.45, size: 0.46 }
}

const ROSTER: Look[] = [
  { shape: 'talyx', hue: 0 },
  { shape: 'cube', hue: 7 },
  { shape: 'tall', hue: 1 },
  { shape: 'slab', hue: 4 },
  { shape: 'stair', hue: 9 },
  { shape: 'twin', hue: 11 },
  { shape: 'tower', hue: 2 },
  { shape: 'cube', hue: 5 },
  { shape: 'tall', hue: 8 }
]

const TALYX_TONES: Tones = ['#e9e9ee', '#2a2a30', '#141418']
const TALYX_INK = '#ffffff'
const STEP_MS = 240
const HOP = 0.35
const WANDER_MS = 2400
/** Where the bots start, below the heading card. */
const START: Tile = [22, 22]
/** How much closer the live world is than the drawn one, so the bots read at their size. */
const ZOOM = 1.6
/** Where on the canvas the bots' home sits, as a share of its height. */
const FOCUS_Y = 0.68

interface Bot extends Look {
  from: Tile
  to: Tile
  /** 0 to 1 along the step from `from` to `to`. */
  t: number
  path: Tile[]
}

const key = ([i, j]: Tile): string => `${i},${j}`

/** The world's tiles in paint order, and each tile's top for finding what the pointer is on. */
const ROWS = visibleRows()
const TILES = new Map<string, { row: number; top: Point[] }>()
ROWS.forEach((row, index) => {
  for (const [i, j] of row) {
    const z = surfaceAt(BIOME, i, j)
    TILES.set(key([i, j]), {
      row: index,
      top: [project(i, j, z), project(i + 1, j, z), project(i + 1, j + 1, z), project(i, j + 1, z)]
    })
  }
})
const TERRAIN: Face[][] = ROWS.map((row) => row.flatMap(([i, j]) => tileFaces(BIOME, i, j)))

function standable([i, j]: Tile): boolean {
  return TILES.has(key([i, j])) && !isWater(BIOME, i, j) && !hasTree(BIOME, i, j)
}

const NEIGHBOURS: Tile[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
]

function canStep(a: Tile, b: Tile): boolean {
  return standable(b) && Math.abs(surfaceAt(BIOME, a[0], a[1]) - surfaceAt(BIOME, b[0], b[1])) <= 1
}

/** The shortest walk from one tile to another, without its start; empty if there is none. */
function walk(from: Tile, to: Tile, taken: Set<string>): Tile[] {
  const came = new Map<string, Tile | null>([[key(from), null]])
  const queue: Tile[] = [from]
  while (queue.length) {
    const here = queue.shift()!
    if (key(here) === key(to)) break
    for (const [di, dj] of NEIGHBOURS) {
      const next: Tile = [here[0] + di, here[1] + dj]
      if (came.has(key(next)) || taken.has(key(next)) || !canStep(here, next)) continue
      came.set(key(next), here)
      queue.push(next)
    }
  }
  if (!came.has(key(to))) return []
  const path: Tile[] = []
  for (let at: Tile | null | undefined = to; at && key(at) !== key(from); at = came.get(key(at)))
    path.unshift(at)
  return path
}

/** The bots' first tiles: free land nearest the middle, one each. */
function startingTiles(count: number): Tile[] {
  const found: Tile[] = []
  for (let ring = 0; found.length < count && ring < 20; ring += 2) {
    for (let di = -ring; di <= ring && found.length < count; di += 2) {
      for (const dj of [-ring, ring]) {
        const tile: Tile = [START[0] + di, START[1] + dj]
        if (standable(tile) && !found.some((t) => key(t) === key(tile))) found.push(tile)
        if (found.length >= count) break
      }
    }
  }
  return found
}

function inside(point: Point, polygon: Point[]): boolean {
  let hit = false
  for (let a = 0, b = polygon.length - 1; a < polygon.length; b = a++) {
    const [xa, ya] = polygon[a]!
    const [xb, yb] = polygon[b]!
    if (
      ya > point[1] !== yb > point[1] &&
      point[0] < ((xb - xa) * (point[1] - ya)) / (yb - ya) + xa
    )
      hit = !hit
  }
  return hit
}

function position(bot: Bot): { i: number; j: number; z: number } {
  const [fi, fj] = bot.from
  const [ti, tj] = bot.to
  const t = bot.t
  const z0 = surfaceAt(BIOME, fi, fj)
  const z1 = surfaceAt(BIOME, ti, tj)
  return {
    i: fi + (ti - fi) * t,
    j: fj + (tj - fj) * t,
    z: z0 + (z1 - z0) * t + Math.sin(Math.PI * t) * HOP
  }
}

function botFaces(bot: Bot): { faces: Face[]; front: Face; ink: string } {
  const { height, size } = BODY[bot.shape]
  const tones: Tones =
    bot.shape === 'talyx'
      ? TALYX_TONES
      : (({ top, left, right }) => [top, left, right] as Tones)(blockTones(bot.hue, false))
  const ink = bot.shape === 'talyx' ? TALYX_INK : blockTones(bot.hue, false).ink
  const faces = boxFaces({ ...position(bot), height, size }, tones)
  return { faces, front: faces[1]!, ink }
}

/** The row a bot is painted after: the nearer of the two tiles it is between. */
function rowOf(bot: Bot): number {
  const near = bot.from[0] + bot.from[1] >= bot.to[0] + bot.to[1] ? bot.from : bot.to
  return TILES.get(key(near))?.row ?? 0
}

const isDark = (): boolean => document.documentElement.dataset.theme === 'dark'

function fill(ctx: CanvasRenderingContext2D, { points, fill: colour }: Face, dark: boolean): void {
  ctx.beginPath()
  points.forEach(([x, y], n) => (n ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
  ctx.fillStyle = dark ? night(colour) : colour
  ctx.fill()
}

function outline(ctx: CanvasRenderingContext2D, points: Point[], colour: string): void {
  ctx.beginPath()
  points.forEach(([x, y], n) => (n ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
  ctx.strokeStyle = colour
  ctx.lineWidth = 5
  ctx.stroke()
}

/** Two tick eyes and a mouth on the bot's front-left face, as its avatar has. */
function face(ctx: CanvasRenderingContext2D, front: Face, ink: string): void {
  const [tl, tr, br, bl] = front.points as [Point, Point, Point, Point]
  const at = (u: number, v: number): Point => {
    const top: Point = [tl[0] + (tr[0] - tl[0]) * u, tl[1] + (tr[1] - tl[1]) * u]
    const bottom: Point = [bl[0] + (br[0] - bl[0]) * u, bl[1] + (br[1] - bl[1]) * u]
    return [top[0] + (bottom[0] - top[0]) * v, top[1] + (bottom[1] - top[1]) * v]
  }
  ctx.strokeStyle = ink
  ctx.lineWidth = 4
  ctx.lineCap = 'round'
  for (const [a, b] of [
    [at(0.32, 0.3), at(0.32, 0.5)],
    [at(0.68, 0.3), at(0.68, 0.5)],
    [at(0.4, 0.68), at(0.6, 0.68)]
  ] as Array<[Point, Point]>) {
    ctx.beginPath()
    ctx.moveTo(a[0], a[1])
    ctx.lineTo(b[0], b[1])
    ctx.stroke()
  }
}

export function LiveWorld() {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const bots: Bot[] = startingTiles(ROSTER.length).map((tile, n) => ({
      ...ROSTER[n]!,
      from: tile,
      to: tile,
      t: 1,
      path: []
    }))
    let selected: Bot | null = null
    let hover: Tile | null = null
    let frame = 0
    let last = 0
    let view = { scale: 1, x: 0, y: 0 }

    const taken = (except: Bot): Set<string> =>
      new Set(bots.filter((b) => b !== except).flatMap((b) => [key(b.to), ...b.path.map(key)]))

    function draw(): void {
      if (!el || !ctx) return
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, el.width, el.height)
      ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y)
      const dark = isDark()
      const byRow = new Map<number, Bot[]>()
      for (const bot of bots) byRow.set(rowOf(bot), [...(byRow.get(rowOf(bot)) ?? []), bot])
      TERRAIN.forEach((faces, row) => {
        for (const f of faces) fill(ctx, f, dark)
        if (hover && TILES.get(key(hover))?.row === row)
          outline(ctx, TILES.get(key(hover))!.top, 'rgba(255,255,255,0.7)')
        for (const bot of byRow.get(row) ?? []) {
          if (bot === selected) outline(ctx, TILES.get(key(bot.to))!.top, '#ffffff')
          const { faces: body, front, ink } = botFaces(bot)
          // The bots keep their colours at night, so they stand out on the dark land.
          for (const f of body) fill(ctx, f, false)
          face(ctx, front, ink)
        }
      })
    }

    function tick(time: number): void {
      const dt = last ? time - last : 0
      last = time
      let moving = false
      for (const bot of bots) {
        if (bot.t < 1) {
          bot.t = still ? 1 : Math.min(1, bot.t + dt / STEP_MS)
          moving = true
        }
        if (bot.t >= 1 && bot.path.length) {
          bot.from = bot.to
          bot.to = bot.path.shift()!
          bot.t = still ? 1 : 0
          moving = true
        }
      }
      draw()
      frame = moving ? requestAnimationFrame(tick) : 0
      if (!moving) last = 0
    }

    function play(): void {
      if (!frame) frame = requestAnimationFrame(tick)
    }

    function send(bot: Bot, target: Tile): void {
      const path = walk(bot.to, target, taken(bot))
      if (!path.length) return
      bot.path = path
      play()
    }

    function resize(): void {
      if (!el) return
      const ratio = window.devicePixelRatio || 1
      el.width = el.clientWidth * ratio
      el.height = el.clientHeight * ratio
      const scale = Math.max(el.width / VIEW_WIDTH, el.height / VIEW_HEIGHT) * ZOOM
      const [fx, fy] = project(START[0] + 0.5, START[1] + 0.5, surfaceAt(BIOME, ...START))
      // Kept inside the drawn tiles, so the canvas never shows past the world's edge.
      const x = Math.min(0, Math.max(el.width - VIEW_WIDTH * scale, el.width / 2 - fx * scale))
      const y = Math.min(
        0,
        Math.max(el.height - VIEW_HEIGHT * scale, el.height * FOCUS_Y - fy * scale)
      )
      view = { scale, x, y }
      draw()
    }

    function worldPoint(event: PointerEvent | MouseEvent): Point {
      const box = el!.getBoundingClientRect()
      const ratio = el!.width / box.width
      return [
        ((event.clientX - box.left) * ratio - view.x) / view.scale,
        ((event.clientY - box.top) * ratio - view.y) / view.scale
      ]
    }

    function botAt(point: Point): Bot | null {
      const front = [...bots].sort((a, b) => rowOf(b) - rowOf(a))
      return front.find((bot) => botFaces(bot).faces.some((f) => inside(point, f.points))) ?? null
    }

    function tileAt(point: Point): Tile | null {
      for (let row = ROWS.length - 1; row >= 0; row -= 1) {
        for (const tile of ROWS[row]!) {
          if (inside(point, TILES.get(key(tile))!.top)) return tile
        }
      }
      return null
    }

    function onMove(event: PointerEvent): void {
      const point = worldPoint(event)
      const onBot = botAt(point)
      el!.style.cursor = onBot ? 'pointer' : 'default'
      const tile = onBot ? null : tileAt(point)
      const next = tile && standable(tile) ? tile : null
      if (key(next ?? [NaN, NaN]) === key(hover ?? [NaN, NaN])) return
      hover = next
      if (!frame) draw()
    }

    function onClick(event: MouseEvent): void {
      const point = worldPoint(event)
      const bot = botAt(point)
      if (bot) {
        selected = selected === bot ? null : bot
        if (!frame) draw()
        return
      }
      const tile = tileAt(point)
      if (!tile || !standable(tile)) return
      const idle = bots.filter((b) => !b.path.length && b.t >= 1)
      const mover =
        selected ??
        idle.sort(
          (a, b) =>
            Math.abs(a.to[0] - tile[0]) +
            Math.abs(a.to[1] - tile[1]) -
            (Math.abs(b.to[0] - tile[0]) + Math.abs(b.to[1] - tile[1]))
        )[0]
      if (mover) send(mover, tile)
    }

    function onLeave(): void {
      hover = null
      if (!frame) draw()
    }

    // Left alone, one bot at a time takes a short stroll, only while the world is on screen.
    let onScreen = false
    const sight = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting ?? false
    })
    sight.observe(el)
    const wander = window.setInterval(() => {
      if (still || !onScreen || document.hidden) return
      const idle = bots.filter((b) => b !== selected && !b.path.length && b.t >= 1)
      const bot = idle[Math.floor(Math.random() * idle.length)]
      if (!bot) return
      const options = NEIGHBOURS.map(([di, dj]): Tile => [bot.to[0] + di, bot.to[1] + dj]).filter(
        (tile) => canStep(bot.to, tile) && !taken(bot).has(key(tile))
      )
      const next = options[Math.floor(Math.random() * options.length)]
      if (next) send(bot, next)
    }, WANDER_MS)

    const observer = new ResizeObserver(resize)
    observer.observe(el)
    const theme = new MutationObserver(() => {
      if (!frame) draw()
    })
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerleave', onLeave)
    el.addEventListener('click', onClick)
    return () => {
      observer.disconnect()
      theme.disconnect()
      sight.disconnect()
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
      el.removeEventListener('click', onClick)
      window.clearInterval(wander)
      cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <div className="absolute inset-0 -z-10">
      <World scene="home" />
      <canvas
        ref={canvas}
        role="img"
        aria-label="A small world of blocks where Talyx bots wander."
        className="absolute inset-0 size-full"
      />
    </div>
  )
}
