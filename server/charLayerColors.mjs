import { PNG } from 'pngjs'
import { colorsFromRgba } from '../shared/imageColors.ts'

function parseColormap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const map = new Map()
  for (const [from, to] of Object.entries(value)) {
    if (typeof to !== 'string') continue
    const target = to.split(',').map(Number)
    if (target.length !== 4 || target.some((channel) => !Number.isFinite(channel))) continue
    map.set(from, target)
  }
  return map.size ? map : null
}

function applyColormap(data, colormap) {
  if (!colormap) return
  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3] === 0) continue
    const key = `${data[offset]},${data[offset + 1]},${data[offset + 2]},${data[offset + 3]}`
    const mapped = colormap.get(key)
    if (!mapped) continue
    data[offset] = mapped[0]
    data[offset + 1] = mapped[1]
    data[offset + 2] = mapped[2]
    data[offset + 3] = mapped[3]
  }
}

/**
 * Résout un fichier de calque (PNG, descripteur ou alias) et en déduit les
 * couleurs UI. `readAsset` doit chercher le fichier dans la chaîne de jeux.
 */
export async function extractCharLayerColors({
  setId,
  folder,
  file,
  readAsset,
  colormap = null,
  depth = 0,
}) {
  if (depth > 16) return null
  const relative = `${setId}/${folder}/${file}`
  let asset
  try {
    asset = await readAsset(relative)
  } catch {
    return null
  }
  if (!asset) return null

  if (file.endsWith('.json')) {
    let content
    try {
      content = JSON.parse(asset.bytes.toString('utf8'))
    } catch {
      return null
    }
    if (!content || typeof content !== 'object' || Array.isArray(content)) return null
    if (content.format === 'codefun-char-alias@1') {
      const source = typeof content.source === 'string' ? content.source : ''
      if (!source) return null
      const nextColormap = colormap ?? parseColormap(content.colormaps?.front ?? content.colormap)
      return extractCharLayerColors({
        setId,
        folder,
        file: source,
        readAsset,
        colormap: nextColormap,
        depth: depth + 1,
      })
    }
    if (content.format === 'codefun-char-layer@1') {
      const source = typeof content.front === 'string'
        ? content.front
        : typeof content.back === 'string'
          ? content.back
          : ''
      if (!source) return null
      return extractCharLayerColors({
        setId,
        folder,
        file: source,
        readAsset,
        colormap,
        depth: depth + 1,
      })
    }
    return null
  }

  if (!file.endsWith('.png')) return null
  let image
  try {
    image = PNG.sync.read(asset.bytes)
  } catch {
    return null
  }
  applyColormap(image.data, colormap)
  return colorsFromRgba(image.data, image.width, image.height)
}
