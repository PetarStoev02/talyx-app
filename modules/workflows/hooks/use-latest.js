// @ts-check
import { useLayoutEffect, useRef } from 'react'

/**
 * A ref that holds `value` as of the last render, for handlers that outlive the render.
 * @template T
 * @param {T} value
 */
export function useLatest(value) {
  const latest = useRef(value)
  useLayoutEffect(() => {
    latest.current = value
  })
  return latest
}
