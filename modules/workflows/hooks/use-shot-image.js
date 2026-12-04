// @ts-check
import { useEffect, useState } from 'react'
import { CHANNELS } from '../channels.js'

/**
 * A screenshot on this computer as an image the page can show (a data URL main reads for it), or
 * null until it arrives or when it cannot be read: the tile then keeps its plain face.
 * @param {import('../channels.js').Invoke} invoke
 * @param {string | null} path
 */
export function useShotImage(invoke, path) {
  const [image, setImage] = useState(/** @type {{ path: string, src: string } | null} */ (null))
  useEffect(() => {
    if (!path) return
    let live = true
    invoke(CHANNELS.SHOT_IMAGE, { path }).then(
      (src) => live && typeof src === 'string' && setImage({ path, src }),
      () => live && setImage(null)
    )
    return () => {
      live = false
    }
  }, [invoke, path])
  return image?.path === path ? image.src : null
}
