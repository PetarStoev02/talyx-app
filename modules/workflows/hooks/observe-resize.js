// @ts-check

/**
 * Calls `onResize` now and each time `element` changes size; returns the stop, for an effect's
 * cleanup.
 * @param {Element} element
 * @param {() => void} onResize
 */
export function observeResize(element, onResize) {
  onResize()
  const observer = new ResizeObserver(onResize)
  observer.observe(element)
  return () => observer.disconnect()
}
