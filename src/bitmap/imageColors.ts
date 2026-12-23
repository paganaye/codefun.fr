import { colorsFromRgba, type ImageColors } from '../../shared/imageColors.ts'

/** Extrait les couleurs d'interface depuis un canvas déjà rendu. */
export function extractCanvasColors(canvas: HTMLCanvasElement): ImageColors | null {
  const context = canvas.getContext('2d')
  if (!context) return null
  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  return colorsFromRgba(image.data, canvas.width, canvas.height)
}
