import { PNG } from 'pngjs'
import { colorsFromRgba } from '../shared/imageColors.ts'

/** Décode un PNG et extrait les couleurs d'interface de ses pixels opaques. */
export function extractImageColors(pngBuffer) {
  let image
  try {
    image = PNG.sync.read(pngBuffer)
  } catch {
    return null
  }
  return colorsFromRgba(image.data, image.width, image.height)
}
