// @ts-check
import { useLayoutEffect, useRef, useState } from 'react'
import { observeResize } from './observe-resize.js'

/** @typedef {{ right: number, mid: number }} CardBox */

/**
 * Where each card sits in the flow, measured after layout, for the NO curves.
 * @param {import('../workflow.js').Block[]} blocks
 */
export function useCardLayout(blocks) {
  const rootRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const cards = useRef(/** @type {Map<string, HTMLButtonElement>} */ (new Map()))
  const [boxes, setBoxes] = useState(/** @type {Map<string, CardBox>} */ (new Map()))
  const order = blocks.map((block) => block.id).join()
  useLayoutEffect(() => {
    // The flow's div is always rendered, so it is mounted by the time a layout effect runs.
    return observeResize(/** @type {HTMLDivElement} */ (rootRef.current), () => {
      const origin = rootRef.current?.getBoundingClientRect()
      if (!origin) return
      /** @type {Map<string, CardBox>} */
      const next = new Map()
      for (const [id, element] of cards.current) {
        const box = element.getBoundingClientRect()
        next.set(id, { right: box.right - origin.left, mid: box.top - origin.top + box.height / 2 })
      }
      setBoxes(next)
    })
  }, [order])
  /** @type {(id: string) => (element: HTMLButtonElement | null) => void} */
  const cardRef = (id) => (element) => {
    if (element) cards.current.set(id, element)
    else cards.current.delete(id)
  }
  return { rootRef, cardRef, boxes }
}
