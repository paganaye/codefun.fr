import { PNG } from 'pngjs'
import { ZZFX_DEFAULT_PARAMS } from '../shared/zzfxDefaults.mjs'
import { TILE_FORMAT } from '../shared/tileMeta.ts'

const TILE_SIZE = 32

/** Decodes raw base64 or a data URL and rejects empty results. */
export function decodeBase64(value, label = 'content') {
  if (typeof value !== 'string') throw new Error(`${label}: base64 string expected`)
  let data = value.trim()
  if (data.startsWith('data:')) {
    const comma = data.indexOf(',')
    if (comma < 0) throw new Error(`${label}: invalid data URL`)
    data = data.slice(comma + 1)
  }
  if (!data) throw new Error(`${label}: empty base64 data`)
  const buffer = Buffer.from(data, 'base64')
  if (!buffer.length) throw new Error(`${label}: empty base64 data`)
  return buffer
}

function decodePng(value, label) {
  const buffer = decodeBase64(value, label)
  if (buffer.length < 24 || buffer.toString('latin1', 1, 4) !== 'PNG') {
    throw new Error(`${label}: valid PNG expected`)
  }
  const image = PNG.sync.read(buffer)
  return { buffer, width: image.width, height: image.height }
}

function blankPng(width, height) {
  return PNG.sync.write(new PNG({ width, height }))
}

function imageIds(metas) {
  const taken = new Set()
  for (const meta of metas) {
    taken.add(meta.id)
    for (const usage of meta.usages ?? []) {
      taken.add(usage.id)
      if (usage.ground) taken.add(usage.ground.id)
      if (usage.decor) taken.add(usage.decor.id)
    }
  }
  return taken
}

export async function nextImageId(assets, gameId, kind) {
  const taken = imageIds(await assets.listFull(gameId))
  let index = 1
  while (taken.has(`${kind}_${index}`)) index += 1
  return `${kind}_${index}`
}

export async function nextAudioId(audio, gameId, kind) {
  const taken = new Set((await audio.list(gameId)).map((asset) => asset.id))
  let index = 1
  while (taken.has(`${kind}_${index}`)) index += 1
  return `${kind}_${index}`
}

export async function nextEffectId(assets, gameId, kind) {
  const taken = new Set((await assets.listEffects(gameId)).map((effect) => effect.id))
  const prefix = kind === 'filter' ? 'filter' : 'effect'
  let index = 1
  while (taken.has(`${prefix}_${index}`)) index += 1
  return `${prefix}_${index}`
}

function cleanTags(tags) {
  if (!Array.isArray(tags)) return []
  return [...new Set(
    tags
      .filter((tag) => typeof tag === 'string')
      .map((tag) => tag.trim().toLowerCase())
      .filter(Boolean),
  )]
}

/** Creates a tile/decor image with the same defaults as the editor's image action. */
export async function createImageAsset(store, assets, gameId, input) {
  const kind = input.kind
  const name = String(input.name ?? '').trim().slice(0, 40)
  if (!name) throw new Error('image: name required')
  const variants = input.variants ?? 1
  if (!Number.isInteger(variants) || variants < 1) throw new Error('image: invalid variants')

  const id = await nextImageId(assets, gameId, kind)
  let width = input.width
  let height = input.height
  let png
  if (input.base64 !== undefined) {
    const decoded = decodePng(input.base64, 'image')
    if (width === undefined) width = decoded.width
    if (height === undefined) {
      if (decoded.height % variants !== 0) {
        throw new Error('image: sheet height is not divisible by variants')
      }
      height = decoded.height / variants
    }
    if (decoded.width !== width || decoded.height !== height * variants) {
      throw new Error(
        `image: expected ${width}x${height * variants} PNG, got ${decoded.width}x${decoded.height}`,
      )
    }
    png = decoded.buffer
  } else {
    width = width ?? TILE_SIZE
    height = height ?? TILE_SIZE
    png = blankPng(width, height * variants)
  }
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error('image: invalid size')
  }

  const collision = kind === 'ground' ? false : (input.collision ?? false)
  const mapUsage = {
    id,
    orientation: input.orientation ?? (kind === 'ground' ? 'horizontal' : 'vertical'),
    tileCenter: input.tileCenter ?? { x: TILE_SIZE / 2, y: TILE_SIZE / 2 },
    collision,
    ...(input.variantCollisions?.length ? { variantCollisions: input.variantCollisions } : {}),
    ...(input.walkSound ? { walkSound: input.walkSound } : {}),
    walkCost: input.walkCost ?? 1,
  }
  const tags = cleanTags(input.tags)
  const usage = {
    id,
    name,
    ...(kind === 'ground' ? { ground: mapUsage } : { decor: mapUsage }),
    ...(input.layer ? { layer: input.layer } : {}),
    ...(input.role ? { role: input.role } : {}),
    ...(input.autotile ? { autotile: input.autotile } : {}),
    ...(tags.length ? { tags } : {}),
    ...(input.category ? { category: input.category } : {}),
  }
  const meta = {
    format: TILE_FORMAT,
    id,
    name,
    usages: [usage],
    ...(input.custom && Object.keys(input.custom).length ? { custom: input.custom } : {}),
    footprint: [Math.ceil(width / TILE_SIZE), Math.ceil(height / TILE_SIZE)],
    w: width,
    h: height,
    anim: 1,
    variants,
    ...(input.fps !== undefined ? { fps: input.fps } : {}),
    ...(input.loop !== undefined ? { loop: input.loop } : {}),
  }
  const saved = await assets.write(gameId, id, meta, png)
  return saved
}

/** Updates image metadata and optionally replaces its PNG sheet. */
export async function updateImageAsset(store, assets, gameId, assetId, input) {
  const current = (await assets.listFull(gameId)).find((meta) => meta.id === assetId)
  if (!current) throw new Error(`Image not found: ${assetId}`)
  const next = structuredClone(current)
  if (input.name !== undefined) {
    const name = String(input.name).trim().slice(0, 40)
    next.name = name || assetId
  }
  if (input.variants !== undefined) next.variants = input.variants
  if (input.width !== undefined) next.w = input.width
  if (input.height !== undefined) next.h = input.height
  if (input.custom !== undefined) {
    if (input.custom === null || !Object.keys(input.custom).length) delete next.custom
    else next.custom = input.custom
  }
  if (input.fps !== undefined) next.fps = input.fps
  if (input.loop !== undefined) next.loop = input.loop
  if (!Number.isInteger(next.variants) || next.variants < 1) {
    throw new Error('image: invalid variants')
  }
  next.footprint = [
    Math.ceil(next.w / TILE_SIZE),
    Math.ceil(next.h / TILE_SIZE),
  ]
  const tags = input.tags === undefined ? undefined : cleanTags(input.tags)
  for (const usage of next.usages ?? []) {
    if (input.layer !== undefined) {
      if (input.layer) usage.layer = input.layer
      else delete usage.layer
    }
    if (input.role !== undefined) {
      if (input.role) usage.role = input.role
      else delete usage.role
    }
    if (input.autotile !== undefined) {
      if (input.autotile) usage.autotile = input.autotile
      else delete usage.autotile
    }
    if (tags !== undefined) {
      if (tags.length) usage.tags = tags
      else delete usage.tags
    }
    if (input.category !== undefined) {
      if (input.category) usage.category = input.category
      else delete usage.category
    }
    for (const mapUsage of [usage.ground, usage.decor]) {
      if (!mapUsage) continue
      if (input.collision !== undefined) mapUsage.collision = input.collision
      if (input.variantCollisions !== undefined) {
        if (input.variantCollisions.length) {
          mapUsage.variantCollisions = input.variantCollisions
        } else {
          delete mapUsage.variantCollisions
        }
      }
      if (input.orientation !== undefined) mapUsage.orientation = input.orientation
      if (input.tileCenter !== undefined) mapUsage.tileCenter = input.tileCenter
      if (input.walkSound !== undefined) {
        if (input.walkSound) mapUsage.walkSound = input.walkSound
        else delete mapUsage.walkSound
      }
      if (input.walkCost !== undefined) mapUsage.walkCost = input.walkCost
    }
  }

  let pngBuffer
  let width
  let height
  if (input.base64 !== undefined) {
    const decoded = decodePng(input.base64, 'image')
    pngBuffer = decoded.buffer
    width = decoded.width
    height = decoded.height
  } else {
    const found = await store.readAsset(gameId, `tiles/${assetId}.png`)
    if (!found) throw new Error(`Image not found: ${assetId}`)
    pngBuffer = found.bytes
    const image = PNG.sync.read(pngBuffer)
    width = image.width
    height = image.height
  }
  const expectedWidth = next.w * next.anim
  const expectedHeight = next.h * next.variants
  if (width !== expectedWidth || height !== expectedHeight) {
    throw new Error(
      `image: expected ${expectedWidth}x${expectedHeight} PNG, got ${width}x${height}`,
    )
  }
  const saved = await assets.write(gameId, assetId, next, pngBuffer)
  return saved
}

export function normalizeZzfxParams(params) {
  if (
    params !== undefined &&
    params !== null &&
    (!Array.isArray(params) || params.length > ZZFX_DEFAULT_PARAMS.length)
  ) {
    throw new Error('audio: invalid ZzFX parameters')
  }
  for (const value of params ?? []) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error('audio: invalid ZzFX parameters')
    }
  }
  return ZZFX_DEFAULT_PARAMS.map((fallback, index) => params?.[index] ?? fallback)
}

export function defaultZzfxSource() {
  return { type: 'zzfx', params: [...ZZFX_DEFAULT_PARAMS] }
}

export const FILTER_EFFECT_DEFAULT_OPS = [
  { type: 'adjust', hue: 0, saturation: 0, contrast: 0, luminance: 0 },
]

export const JS_EFFECT_DEFAULT = {
  preset: 'pixelate',
  duration: 0.6,
  params: { pixelSize: 16 },
}
