// @ts-check
// A checklist item from an issue (markdown.jsx): what names its box, and what stays under it.

/** @typedef {import('react').ReactNode} ReactNode */

// What a list item may hold under its text: kept out of the box's label.
/** @type {Set<unknown>} */
const BLOCKS = new Set(['ul', 'ol', 'p', 'pre', 'blockquote', 'div', 'table'])

/**
 * Splits a list item's children (React elements, or anything with a `type`) when the first is the
 * checklist's `box`: the label is its inline text, or in a loose list (text in a paragraph) that
 * paragraph's words; the rest stays below. Null for an item that is not a checklist's.
 * @param {ReactNode[]} children
 * @param {unknown} box
 * @returns {{ box: ReactNode, label: ReactNode[], below: ReactNode[] } | null}
 */
export function checklistParts([first, ...rest], box) {
  if (typeOf(first) !== box) return null
  /** @param {ReactNode} node */
  const isBlock = (node) => BLOCKS.has(typeOf(node))
  const inline = rest.filter((node) => !isBlock(node))
  const below = rest.filter(isBlock)
  if (inline.some(hasText) || typeOf(below[0]) !== 'p') return { box: first, label: inline, below }
  // A `p` is an element, so it has props.
  const paragraph = /** @type {import('react').ReactElement<{ children?: ReactNode }>} */ (below[0])
  return { box: first, label: [paragraph.props.children], below: below.slice(1) }
}

/**
 * The node's `type` (an element's tag or component); undefined for text and the like.
 * @param {unknown} node
 */
function typeOf(node) {
  return typeof node === 'object' && node !== null && 'type' in node ? node.type : undefined
}

/** @param {unknown} node */
function hasText(node) {
  return typeof node === 'string' ? node.trim() !== '' : node != null && node !== false
}
