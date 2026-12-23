/** Built-in TV-style calibration card used as the default filter preview. */
export const CALIBRATION_WIDTH = 160
export const CALIBRATION_HEIGHT = 120

let cached: HTMLCanvasElement | null = null

function drawBars(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const colors = ['#f2f2f2', '#f5d74a', '#43d6c7', '#43c65a', '#cc4bd8', '#e34d4d', '#4a63e8']
  const barWidth = width / colors.length
  colors.forEach((color, index) => {
    ctx.fillStyle = color
    ctx.fillRect(Math.round(index * barWidth), 0, Math.ceil(barWidth), Math.round(height * 0.42))
  })
}

function drawGrayscale(ctx: CanvasRenderingContext2D, width: number, y: number, height: number): void {
  const steps = 16
  const stepWidth = width / steps
  for (let index = 0; index < steps; index++) {
    const value = Math.round((index / (steps - 1)) * 255)
    ctx.fillStyle = `rgb(${value} ${value} ${value})`
    ctx.fillRect(Math.round(index * stepWidth), y, Math.ceil(stepWidth), height)
  }
}

function drawGrid(ctx: CanvasRenderingContext2D, width: number, height: number, top: number): void {
  const left = 6
  const w = width - 12
  const h = height - top - 24
  ctx.save()
  ctx.beginPath()
  ctx.rect(left, top, w, h)
  ctx.clip()
  ctx.fillStyle = '#101725'
  ctx.fillRect(left, top, w, h)
  ctx.strokeStyle = 'rgb(255 255 255 / 24%)'
  ctx.lineWidth = 1
  for (let x = left; x <= left + w; x += 8) {
    ctx.beginPath()
    ctx.moveTo(x + 0.5, top)
    ctx.lineTo(x + 0.5, top + h)
    ctx.stroke()
  }
  for (let y = top; y <= top + h; y += 8) {
    ctx.beginPath()
    ctx.moveTo(left, y + 0.5)
    ctx.lineTo(left + w, y + 0.5)
    ctx.stroke()
  }
  // Colour target and concentric circles make hue/rotation easy to read.
  ctx.fillStyle = '#e34d4d'
  ctx.fillRect(left + 8, top + 8, 22, 22)
  ctx.fillStyle = '#43c65a'
  ctx.fillRect(left + 36, top + 8, 22, 22)
  ctx.strokeStyle = '#f2f2f2'
  ctx.lineWidth = 2
  for (const radius of [10, 18, 26]) {
    ctx.beginPath()
    ctx.arc(left + w - 34, top + h / 2, radius, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
}

function drawLabel(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const labelHeight = 20
  ctx.fillStyle = '#05050a'
  ctx.fillRect(0, height - labelHeight, width, labelHeight)
  ctx.fillStyle = '#f2f2f2'
  ctx.font = 'bold 13px monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('Codefun TV', width / 2, height - labelHeight / 2 + 1)
}

/** Returns the shared calibration image, creating it on first use. */
export function calibrationImage(): HTMLCanvasElement {
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = CALIBRATION_WIDTH
  canvas.height = CALIBRATION_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    cached = canvas
    return canvas
  }
  ctx.imageSmoothingEnabled = false
  ctx.fillStyle = '#05050a'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  drawBars(ctx, canvas.width, canvas.height)
  const barsHeight = Math.round(canvas.height * 0.42)
  drawGrayscale(ctx, canvas.width, barsHeight, 14)
  drawGrid(ctx, canvas.width, canvas.height, barsHeight + 14)
  drawLabel(ctx, canvas.width, canvas.height)
  cached = canvas
  return canvas
}
