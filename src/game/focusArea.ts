export interface ScreenRect {
  x: number
  y: number
  width: number
  height: number
}

function intersects(a: ScreenRect, b: ScreenRect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x
    && a.y < b.y + b.height && a.y + a.height > b.y
}

function clampRect(rect: ScreenRect, width: number, height: number): ScreenRect | null {
  const left = Math.max(0, Math.min(width, rect.x))
  const top = Math.max(0, Math.min(height, rect.y))
  const right = Math.max(0, Math.min(width, rect.x + rect.width))
  const bottom = Math.max(0, Math.min(height, rect.y + rect.height))
  if (right <= left || bottom <= top) return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * Trouve le plus grand rectangle libre d'un écran en évitant des rectangles
 * occupés (HUD, dialogues, bandeau). Les coordonnées sont en pixels logiques.
 *
 * Algorithme : compression des coordonnées sur les bords des obstacles, puis
 * recherche exhaustive des intervalles horizontaux et verticaux libres.
 * Le nombre d'obstacles est petit, donc le coût reste négligeable.
 */
export function largestFreeRect(
  width: number,
  height: number,
  blocked: ScreenRect[],
): ScreenRect {
  const viewport: ScreenRect = { x: 0, y: 0, width, height }
  const obstacles = blocked
    .map((rect) => clampRect(rect, width, height))
    .filter((rect): rect is ScreenRect => rect !== null)
    .filter((rect) => intersects(rect, viewport))

  if (!obstacles.length) return viewport

  const xs = [...new Set([
    0,
    width,
    ...obstacles.flatMap((rect) => [rect.x, rect.x + rect.width]),
  ])].sort((a, b) => a - b)
  const ys = [...new Set([
    0,
    height,
    ...obstacles.flatMap((rect) => [rect.y, rect.y + rect.height]),
  ])].sort((a, b) => a - b)

  const columns = xs.length - 1
  const rows = ys.length - 1
  if (columns <= 0 || rows <= 0) return viewport

  const occupied: boolean[][] = Array.from({ length: rows }, () => Array(columns).fill(false))
  for (let row = 0; row < rows; row += 1) {
    const top = ys[row]!
    const bottom = ys[row + 1]!
    for (let column = 0; column < columns; column += 1) {
      const left = xs[column]!
      const right = xs[column + 1]!
      const cell = { x: left, y: top, width: right - left, height: bottom - top }
      occupied[row]![column] = obstacles.some((rect) => intersects(cell, rect))
    }
  }

  let best: ScreenRect = { x: 0, y: 0, width: 0, height: 0 }
  for (let topRow = 0; topRow < rows; topRow += 1) {
    const freeColumns = Array(columns).fill(true)
    for (let bottomRow = topRow; bottomRow < rows; bottomRow += 1) {
      for (let column = 0; column < columns; column += 1) {
        freeColumns[column] = freeColumns[column] && !occupied[bottomRow]![column]
      }
      const rectHeight = ys[bottomRow + 1]! - ys[topRow]!
      let column = 0
      while (column < columns) {
        if (!freeColumns[column]) {
          column += 1
          continue
        }
        const start = column
        let rectWidth = 0
        while (column < columns && freeColumns[column]) {
          rectWidth += xs[column + 1]! - xs[column]!
          column += 1
        }
        const area = rectWidth * rectHeight
        if (area > best.width * best.height) {
          best = { x: xs[start]!, y: ys[topRow]!, width: rectWidth, height: rectHeight }
        }
      }
    }
  }

  return best.width > 0 && best.height > 0 ? best : viewport
}
