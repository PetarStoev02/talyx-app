// @ts-check
// A workflow's shape: an isometric figure of several boxes, so it never reads as a bot (one block).
// Boxes are drawn back to front with the bots' three tones: light top, mid left, dark right.

/** The shapes a workflow can take, in the picker's order. */
export const WORKFLOW_SHAPES = ['stairs', 'stack', 'track', 'loop', 'chain']

/** @type {Record<string, string>} */
export const SHAPE_LABELS = {
  stairs: 'Stairs',
  stack: 'Stack',
  track: 'Track',
  loop: 'Loop',
  chain: 'Chain'
}

// Each shape's boxes: [x, y, z, width, depth, height], in box units.
/** @typedef {[number, number, number, number, number, number]} Box */
/** @type {Record<string, Box[]>} */
const BOXES = {
  // Three steps, rising: the steps of a workflow in order.
  stairs: [0, 1, 2].map((step) => [0, step, 0, 3, 1, 3 - step]),
  // Three shrinking layers: a pipeline.
  stack: [0, 1, 2].map((layer) => [
    0.4 * layer,
    0.4 * layer,
    layer * 0.7,
    3 - 0.8 * layer,
    3 - 0.8 * layer,
    0.7
  ]),
  // An L: a flow that turns.
  track: [
    [0, 0, 0, 1, 3, 0.8],
    [1, 2, 0, 2, 1, 0.8]
  ],
  // A ring of four: rounds until done.
  loop: [
    [0, 0, 0, 3, 0.9, 0.9],
    [0, 0.9, 0, 0.9, 1.2, 0.9],
    [2.1, 0.9, 0, 0.9, 1.2, 0.9],
    [0, 2.1, 0, 3, 0.9, 0.9]
  ],
  // Two blocks joined by a bar: step to step.
  chain: [
    [0, -0.6, 0, 1.4, 1.4, 1.4],
    [0.45, 0.6, 0.45, 0.5, 1.6, 0.5],
    [0, 2, 0, 1.4, 1.4, 1.4]
  ]
}

const COS = Math.cos(Math.PI / 6)
const SIN = Math.sin(Math.PI / 6)

/**
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {[number, number]}
 */
function project(x, y, z) {
  return [(x - y) * COS, (x + y) * SIN - z]
}

/**
 * The shape's faces, back to front, each { points: "x,y …", tone: 'top' | 'left' | 'right' }, and a
 * square viewBox around them with a small margin.
 * @param {string} shape
 */
export function shapeFaces(shape) {
  const boxes = [...(BOXES[shape] ?? BOXES.stairs)].sort(
    (a, b) => a[0] + a[1] + a[2] * 0.01 - (b[0] + b[1] + b[2] * 0.01)
  )
  const faces = boxes.flatMap(boxFaces)
  const points = faces.flatMap((face) => face.corners)
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const [minX, minY] = [Math.min(...xs), Math.min(...ys)]
  const [width, height] = [Math.max(...xs) - minX, Math.max(...ys) - minY]
  const side = Math.max(width, height) * 1.16
  const viewBox = [minX - (side - width) / 2, minY - (side - height) / 2, side, side].map((value) =>
    round(value)
  )
  return {
    viewBox: viewBox.join(' '),
    faces: faces.map(({ corners, tone }) => ({
      tone,
      points: corners.map(([x, y]) => `${round(x)},${round(y)}`).join(' ')
    }))
  }
}

/**
 * @param {Box} box
 * @returns {{ tone: 'top' | 'left' | 'right', corners: [number, number][] }[]}
 */
function boxFaces([x, y, z, w, d, h]) {
  /** @param {number} dx @param {number} dy @param {number} dz */
  const at = (dx, dy, dz) => project(x + dx, y + dy, z + dz)
  return [
    { tone: 'top', corners: [at(0, 0, h), at(w, 0, h), at(w, d, h), at(0, d, h)] },
    { tone: 'left', corners: [at(0, d, 0), at(w, d, 0), at(w, d, h), at(0, d, h)] },
    { tone: 'right', corners: [at(w, 0, 0), at(w, d, 0), at(w, d, h), at(w, 0, h)] }
  ]
}

/** @param {number} value */
function round(value) {
  return Math.round(value * 100) / 100
}

// The bots' hues (oklch angles), for a Talyx that does not hand them over.
export const FALLBACK_HUES = [20, 50, 80, 110, 140, 170, 200, 230, 260, 285, 310, 340]

/**
 * The three tones of a hue, as Talyx draws the bots' blocks.
 * @param {number} angle
 */
export function shapeTones(angle) {
  return {
    top: `oklch(0.9 0.07 ${angle})`,
    left: `oklch(0.7 0.13 ${angle})`,
    right: `oklch(0.52 0.13 ${angle})`
  }
}
