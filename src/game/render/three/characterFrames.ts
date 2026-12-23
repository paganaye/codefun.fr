/**
 * Compose l'atlas du joueur côté client à partir des PNG canoniques et des JSON
 * de transformation pré-générés.
 *
 * Aucun PNG combiné n'est stocké : la géométrie, les alias de palette et la
 * composition front/back sont résolus ici, puis le résultat est mis en cache.
 */
import * as THREE from 'three'
import { withGameVersion } from '@/game/gameVersion'
import { PIXEL_ART } from '@/AppConsts'
import type { Facing } from '@/game/pipoya'
import { DEFAULT_APPEARANCE, type NpcAppearance } from '@/game/npcs'
import { loadCharSets, type CharGeometry, type CharLayer, type CharSet } from '@/game/chars'
import { quantizeRgba } from '@/bitmap/quantize.ts'
import { loadCharSkinMeta, type CharSkinMeta } from '@/game/charSkinMeta'
import { exclusionToTile, resolveCharacterAnchor, type AssetAnchor, type TileCenter } from '@/game/anchor'
import { DEBUG, DEFAULT_CHAR_EXCLUSION_ZONE, DEFAULT_CHAR_TILE_MIDDLE } from '@/AppConsts'
import type { CollisionBox } from '@/game/codefunPng'
import { extractCanvasColors } from '@/bitmap/imageColors'
import type { ImageColors } from '@/game/imageColors'

const FRAMES = 3
const DIRECTIONS: Facing[] = ['down', 'left', 'right', 'up']
const SHADOW_LAYERS = new Set(['13Shadow', '18Shadow'])

export interface PlayerFrames {
  frameWidth: number
  frameHeight: number
  directions: Record<Facing, THREE.Texture[]>
  /** Image point aligned with the tile centre. */
  tileCenter?: TileCenter | null
  /** Placement dérivé de la frame, identique dans toutes les directions. */
  anchor: AssetAnchor
  /**
   * Exclusion réelle en coordonnées de tile, relative au coin de la case.
   * Utilisée par la collision et par le debug.
   */
  footprint: CollisionBox | null
}

export interface LoadedPlayerFrames {
  frames: PlayerFrames
  textures: THREE.Texture[]
  skin: CharSkinMeta
}

type ColorMap = Record<string, string>

interface CharLayerDescriptor {
  format: 'codefun-char-layer@1'
  geometry?: string
  front?: string
  back?: string
}

interface CharAlias {
  format: 'codefun-char-alias@1'
  source: string
  colormap?: ColorMap
  colormaps?: { front?: ColorMap; back?: ColorMap }
}

export interface ResolvedLayer {
  front?: HTMLImageElement
  back?: HTMLImageElement
  colormaps: { front?: ColorMap; back?: ColorMap }
}

let assetVersion = 0
const imageCache = new Map<string, Promise<HTMLImageElement>>()
const jsonCache = new Map<string, Promise<unknown>>()
const frameCache = new Map<string, LoadedPlayerFrames>()
const pendingFrames = new Map<string, Promise<LoadedPlayerFrames>>()

function charUrl(gameId: string, setId: string, folder: string, file: string): string {
  const set = encodeURIComponent(setId)
  const category = encodeURIComponent(folder)
  return withGameVersion(`/api/chars/${set}/${category}/${encodeURIComponent(file)}?game=${encodeURIComponent(gameId)}&v=${assetVersion}`)
}

function loadImage(url: string): Promise<HTMLImageElement> {
  let promise = imageCache.get(url)
  if (!promise) {
    promise = new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error(`Image introuvable : ${url}`))
      image.src = url
    })
    imageCache.set(url, promise)
    promise.catch(() => imageCache.delete(url))
  }
  return promise
}

function loadJson<T>(url: string): Promise<T> {
  let promise = jsonCache.get(url)
  if (!promise) {
    promise = fetch(url, { cache: 'no-store' }).then(async (response) => {
      if (!response.ok) throw new Error(`JSON introuvable : ${url}`)
      return (await response.json()) as T
    })
    jsonCache.set(url, promise)
    promise.catch(() => jsonCache.delete(url))
  }
  return promise as Promise<T>
}

async function loadOptionalJson<T>(url: string): Promise<T | null> {
  try {
    return await loadJson<T>(url)
  } catch {
    return null
  }
}

export async function resolveLayer(
  gameId: string,
  setId: string,
  folder: string,
  file: string,
  backed: boolean,
): Promise<ResolvedLayer> {
  const baseUrl = charUrl(gameId, setId, folder, file)

  if (file.endsWith('.json')) {
    const json = await loadJson<CharLayerDescriptor | CharAlias>(baseUrl)
    if (json.format === 'codefun-char-alias@1') {
      const source = await resolveLayer(gameId, setId, folder, json.source, backed)
      return {
        front: source.front,
        back: source.back,
        colormaps: {
          front: json.colormaps?.front ?? json.colormap ?? source.colormaps.front,
          back: json.colormaps?.back ?? json.colormap ?? source.colormaps.back,
        },
      }
    }
    const [front, back] = await Promise.all([
      json.front ? loadImage(charUrl(gameId, setId, folder, json.front)) : Promise.resolve(undefined),
      json.back ? loadImage(charUrl(gameId, setId, folder, json.back)) : Promise.resolve(undefined),
    ])
    return { front, back, colormaps: {} }
  }

  // Un PNG canonique avec un JSON voisin est une couche backed : le descripteur
  // contient le front et l'arrière. Sinon c'est une image simple.
  const descriptor = backed
    ? await loadOptionalJson<CharLayerDescriptor>(
        charUrl(gameId, setId, folder, file.replace(/\.png$/i, '.json')),
      )
    : null
  if (descriptor?.format === 'codefun-char-layer@1') {
    const [front, back] = await Promise.all([
      descriptor.front
        ? loadImage(charUrl(gameId, setId, folder, descriptor.front))
        : Promise.resolve(undefined),
      descriptor.back
        ? loadImage(charUrl(gameId, setId, folder, descriptor.back))
        : Promise.resolve(undefined),
    ])
    return { front, back, colormaps: {} }
  }

  return { front: await loadImage(baseUrl), colormaps: {} }
}

function appearanceKey(appearance: NpcAppearance, gameId: string): string {
  const layers = Object.entries(appearance.layers)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([folder, file]) => `${folder}:${file}`)
    .join('|')
  return `${gameId}|${appearance.set}|${layers}`
}

const LAYER_ORDER = [
  '00Body',
  '01Body',
  '00Head',
  '02Head',
  '00Skin',
  '01Shoes',
  '03Shoes',
  '01Costume',
  '04Costume',
  '02Eye',
  '05Eye',
  '03Hair',
  '06Hair',
  '03HairHat',
  '07HairHat',
  '04HairAdd',
  '08HairAdd',
  '05Hat',
  '09Hat',
  '06Glasses',
  '10Glasses',
  '07Cloak',
  '11Cloak',
  '08Makeup',
  '12Makeup',
  '09Beard',
  '13Beard',
  '10Ear',
  '14Ear',
  '11Tail',
  '15Tail',
  '12Item',
  '16ItemLeft',
  '17ItemRight',
  '13Shadow',
  '18Shadow',
]

function layerRank(folder: string): number {
  const index = LAYER_ORDER.indexOf(folder)
  return index === -1 ? LAYER_ORDER.length : index
}

function orderedLayers(set: CharSet, appearance: NpcAppearance): CharLayer[] {
  return set.layers
    .filter((layer) => appearance.layers[layer.folder])
    .sort((left, right) => layerRank(left.folder) - layerRank(right.folder))
}

function textureFromCanvas(canvas: HTMLCanvasElement): THREE.Texture {
  const texture = new THREE.CanvasTexture(canvas)
  texture.magFilter = PIXEL_ART ? THREE.NearestFilter : THREE.LinearFilter
  texture.minFilter = PIXEL_ART ? THREE.NearestFilter : THREE.LinearFilter
  texture.generateMipmaps = false
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** Rendu neutre quand le jeu n'a encore aucun charset (jeu sans librairie). */
function emptyPlayerFrames(): LoadedPlayerFrames {
  const frameWidth = 32
  const frameHeight = 32
  const directions = {
    down: [],
    left: [],
    right: [],
    up: [],
  } as Record<Facing, THREE.Texture[]>
  const textures: THREE.Texture[] = []
  for (const facing of DIRECTIONS) {
    for (let frame = 0; frame < FRAMES; frame++) {
      const canvas = document.createElement('canvas')
      canvas.width = frameWidth
      canvas.height = frameHeight
      const texture = textureFromCanvas(canvas)
      directions[facing].push(texture)
      textures.push(texture)
    }
  }
  return {
    frames: {
      frameWidth,
      frameHeight,
      directions,
      anchor: resolveCharacterAnchor(frameWidth),
      footprint: null,
    },
    textures,
    skin: {},
  }
}

function colorKey(data: Uint8ClampedArray, offset: number): string {
  return `${data[offset]},${data[offset + 1]},${data[offset + 2]},${data[offset + 3]}`
}

function applyColorMap(data: Uint8ClampedArray, map: ColorMap | undefined): void {
  if (!map) return
  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3] === 0) continue
    const mapped = map[colorKey(data, offset)]
    if (!mapped) continue
    const [red, green, blue, alpha] = mapped.split(',').map(Number)
    data[offset] = red ?? 0
    data[offset + 1] = green ?? 0
    data[offset + 2] = blue ?? 0
    data[offset + 3] = alpha ?? 0
  }
}

/** Rend une frame 32×64 à partir d'une frame source 32×32 + profil x/y. */
export function renderLayerFrame(
  image: HTMLImageElement,
  direction: number,
  frame: number,
  geometry: CharGeometry,
  colormap: ColorMap | undefined,
): HTMLCanvasElement {
  const [sourceWidth, sourceHeight] = geometry.from
  const [outputWidth, outputHeight] = geometry.to
  const source = document.createElement('canvas')
  source.width = sourceWidth
  source.height = sourceHeight
  const sourceContext = source.getContext('2d')
  if (!sourceContext) throw new Error('Canvas 2D indisponible')
  sourceContext.imageSmoothingEnabled = false
  sourceContext.drawImage(
    image,
    frame * sourceWidth,
    direction * sourceHeight,
    sourceWidth,
    sourceHeight,
    0,
    0,
    sourceWidth,
    sourceHeight,
  )
  const pixels = sourceContext.getImageData(0, 0, sourceWidth, sourceHeight)
  applyColorMap(pixels.data, colormap)

  const canvas = document.createElement('canvas')
  canvas.width = outputWidth
  canvas.height = outputHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D indisponible')
  context.imageSmoothingEnabled = false

  const output = context.createImageData(outputWidth, outputHeight)
  for (let y = 0; y < geometry.y.length; y++) {
    const sourceY = geometry.y[y]
    if (sourceY === undefined || sourceY < 0) continue
    for (let x = 0; x < geometry.x.length; x++) {
      const sourceX = geometry.x[x]
      if (sourceX === undefined || sourceX < 0) continue
      const from = (sourceY * sourceWidth + sourceX) * 4
      const to = (y * outputWidth + x) * 4
      output.data[to] = pixels.data[from] ?? 0
      output.data[to + 1] = pixels.data[from + 1] ?? 0
      output.data[to + 2] = pixels.data[from + 2] ?? 0
      output.data[to + 3] = pixels.data[from + 3] ?? 0
    }
  }
  context.putImageData(output, 0, 0)
  return canvas
}

function ditherCanvas(canvas: HTMLCanvasElement): void {
  const context = canvas.getContext('2d')
  if (!context) return
  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  const data = new Uint8Array(image.data)
  quantizeRgba(data, canvas.width, canvas.height, 'bayer2')
  image.data.set(data)
  context.putImageData(image, 0, 0)
}


export interface ComposeFrameOptions {
  direction?: number
  frame?: number
  override?: {
    folder: string
    front?: HTMLCanvasElement
    back?: HTMLCanvasElement
  }
  dither?: boolean
}

/** Compose une frame complète, avec une couche éventuellement remplacée par l'éditeur. */
export async function composeAppearanceFrame(
  appearance: NpcAppearance,
  gameId: string,
  options: ComposeFrameOptions = {},
): Promise<HTMLCanvasElement> {
  const sets = await loadCharSets(gameId)
  const setId = appearance.set
  const set = sets.find((entry) => entry.id === setId)
  if (!set) {
    // Un jeu peut ne contenir aucun charset, ou l'apparence venir d'un autre
    // jeu : on rend un calque vide au lieu de bloquer l'édition ou le jeu.
    const canvas = document.createElement('canvas')
    canvas.width = 32
    canvas.height = 32
    return canvas
  }
  if (!set.geometry) throw new Error(`Profil de géométrie manquant : ${appearance.set}`)

  const direction = options.direction ?? 0
  const frame = options.frame ?? 0
  const layers = await Promise.all(
    orderedLayers(set, appearance).map(async (layer) => {
      const file = appearance.layers[layer.folder]
      if (!file) throw new Error(`Fichier manquant pour ${layer.folder}`)
      return { layer, asset: await resolveLayer(gameId, set.id, layer.folder, file, layer.backed) }
    }),
  )

  const canvas = document.createElement('canvas')
  canvas.width = set.geometry.to[0]
  canvas.height = set.geometry.to[1]
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D indisponible')
  context.imageSmoothingEnabled = false

  const drawAsset = (asset: ResolvedLayer, side: 'front' | 'back'): void => {
    const image = asset[side]
    if (!image) return
    context.drawImage(
      renderLayerFrame(image, direction, frame, set.geometry!, asset.colormaps[side]),
      0,
      0,
    )
  }

  const drawOverride = (side: 'front' | 'back'): boolean => {
    const override = options.override
    if (!override) return false
    const image = override[side]
    if (!image) return false
    context.drawImage(image, 0, 0)
    return true
  }

  const shadow = layers.find(({ layer }) => SHADOW_LAYERS.has(layer.folder))
  if (shadow) {
    if (shadow.layer.folder !== options.override?.folder) drawAsset(shadow.asset, 'front')
  }
  for (const entry of layers) {
    if (!entry.asset.back) continue
    if (entry.layer.folder === options.override?.folder) drawOverride('back')
    else drawAsset(entry.asset, 'back')
  }
  for (const entry of layers) {
    if (SHADOW_LAYERS.has(entry.layer.folder)) continue
    if (entry.layer.folder === options.override?.folder) drawOverride('front')
    else drawAsset(entry.asset, 'front')
  }

  if (options.dither !== false) ditherCanvas(canvas)
  return canvas
}

/** Couleurs UI de l'avatar composé, utilisées par les listes de personnages. */
export async function loadCharacterAvatarColors(
  appearance: NpcAppearance,
  gameId = 'demo',
): Promise<ImageColors | null> {
  const frame = await composeAppearanceFrame(appearance, gameId, {
    direction: 0,
    frame: 0,
  })
  return extractCanvasColors(frame)
}

async function compose(appearance: NpcAppearance, gameId: string): Promise<LoadedPlayerFrames> {
  const sets = await loadCharSets(gameId)
  const setId = appearance.set
  const set = sets.find((entry) => entry.id === setId)
  if (!set) return emptyPlayerFrames()
  if (!set.geometry) throw new Error(`Profil de géométrie manquant : ${appearance.set}`)
  const skinFile = appearance.layers['00Skin']
  const skin = skinFile
    ? await loadCharSkinMeta(gameId, set.id, '00Skin', skinFile)
    : {}

  const resolved = await Promise.all(
    orderedLayers(set, appearance).map(async (layer) => {
      const file = appearance.layers[layer.folder]
      if (!file) return null
      try {
        return { layer, asset: await resolveLayer(gameId, set.id, layer.folder, file, layer.backed) }
      } catch (error) {
        // Une couche absente (asset supprimé, mauvais nom de fichier) ne doit
        // pas casser tout le personnage : on ignore l'accessoire et on garde
        // le corps, les cheveux et les vêtements.
        console.warn('[personnage] couche ignorée', set.id, layer.folder, file, error)
        return null
      }
    }),
  )
  const layers = resolved.filter((entry): entry is NonNullable<typeof entry> => entry !== null)
  if (!layers.length) throw new Error(`Aucune couche chargée pour ${appearance.set}`)

  const shadow = layers.find(({ layer }) => SHADOW_LAYERS.has(layer.folder))
  const backed = layers.filter(({ asset }) => asset.back)
  const normal = layers.filter(({ layer }) => !SHADOW_LAYERS.has(layer.folder))

  const directions = {
    down: [],
    left: [],
    right: [],
    up: [],
  } as Record<Facing, THREE.Texture[]>
  const textures: THREE.Texture[] = []

  for (const [row, facing] of DIRECTIONS.entries()) {
    for (let frame = 0; frame < FRAMES; frame++) {
      const [frameWidth, frameHeight] = set.geometry.to
      const canvas = document.createElement('canvas')
      canvas.width = frameWidth
      canvas.height = frameHeight
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas 2D indisponible')
      context.imageSmoothingEnabled = false

      const draw = (asset: ResolvedLayer, side: 'front' | 'back'): void => {
        const image = asset[side]
        if (!image) return
        const rendered = renderLayerFrame(
          image,
          row,
          frame,
          set.geometry!,
          asset.colormaps[side],
        )
        context.drawImage(rendered, 0, 0)
      }

      if (shadow) draw(shadow.asset, 'front')
      for (const entry of backed) draw(entry.asset, 'back')
      for (const entry of normal) draw(entry.asset, 'front')

      // Le dithering est appliqué une seule fois à la frame composée.
      ditherCanvas(canvas)

      const texture = textureFromCanvas(canvas)
      directions[facing].push(texture)
      textures.push(texture)
    }
  }

  const frameWidth = set.geometry.to[0]
  const frameHeight = set.geometry.to[1]
  const tileCenter = skin.tileCenter ?? {
    x: frameWidth / 2,
    y: DEFAULT_CHAR_TILE_MIDDLE,
  }
  const anchor = resolveCharacterAnchor(frameWidth, tileCenter)
  const exclusion = skin.exclusionZone === undefined ? DEFAULT_CHAR_EXCLUSION_ZONE : skin.exclusionZone
  const footprint = exclusion ? exclusionToTile(exclusion, anchor) : null
  return {
    frames: {
      frameWidth,
      frameHeight,
      directions,
      tileCenter: skin.tileCenter ?? null,
      anchor,
      footprint,
    },
    textures,
    skin,
  }
}

const portraitCache = new Map<string, Promise<string>>()

/** Portrait 64×64 : tête de la frame « face » du personnage composé. */
export function loadCharacterPortrait(
  appearance: NpcAppearance,
  gameId = 'demo',
): Promise<string> {
  const key = appearanceKey(appearance, gameId)
  const cached = portraitCache.get(key)
  if (cached) return cached

  const pending = composeAppearanceFrame(appearance, gameId, {
    direction: 0,
    frame: 0,
  }).then((frame) => {
    const sourceWidth = Math.min(32, frame.width)
    const sourceHeight = Math.min(32, frame.height)
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 64
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2D indisponible')
    context.imageSmoothingEnabled = false
    context.drawImage(frame, 0, 0, sourceWidth, sourceHeight, 0, 0, 64, 64)
    return canvas.toDataURL('image/png')
  })

  portraitCache.set(key, pending)
  pending.catch(() => portraitCache.delete(key))
  return pending
}

export function loadPlayerFrames(
  appearance: NpcAppearance = DEFAULT_APPEARANCE,
  gameId = 'demo',
): Promise<LoadedPlayerFrames> {
  const key = appearanceKey(appearance, gameId)
  const cached = frameCache.get(key)
  if (cached) {
    if (DEBUG.ASSETS) console.log('[debug][assets] character frames cache hit', key)
    return Promise.resolve(cached)
  }
  if (DEBUG.ASSETS) console.log('[debug][assets] character frames load', key)

  let pending = pendingFrames.get(key)
  if (!pending) {
    pending = compose(appearance, gameId)
      .then((loaded) => {
        frameCache.set(key, loaded)
        if (DEBUG.ASSETS) {
          console.log('[debug][assets] character frames ready', {
            key,
            anchor: loaded.frames.anchor,
            footprint: loaded.frames.footprint,
          })
        }
        return loaded
      })
      .finally(() => pendingFrames.delete(key))
    pendingFrames.set(key, pending)
  }
  return pending
}

/** Vide les caches d'images/JSON après une retouche de couche. */
export function clearCharacterAssetCache(): void {
  assetVersion++
  imageCache.clear()
  jsonCache.clear()
  frameCache.clear()
  pendingFrames.clear()
  portraitCache.clear()
}

export function releasePlayerFrames(loaded: LoadedPlayerFrames): void {
  for (const [key, value] of frameCache) {
    if (value === loaded) frameCache.delete(key)
  }
  for (const texture of loaded.textures) texture.dispose()
}
