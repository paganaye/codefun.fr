import { PIXEL_ART } from '@/AppConsts'
import * as THREE from 'three'
import type { CodefunTiles } from '@/game/codefunTiles'
import type { CodefunTileMeta } from '@/game/codefunPng'
import type { Tile3DMap } from './game3d'
import { applyFilterOpsToSheet } from '@/game/imageFilters'

export interface Tiles3DOptions {
  /** Darkens one pixel on the right and bottom edges of ground tiles. Defaults to true. */
  darkenGroundEdges?: boolean
  /** Builds textures only for these tiles; empty means all loaded tiles. */
  tileIds?: Iterable<string>
}

function darkenGroundTileEdges(ctx: CanvasRenderingContext2D, meta: CodefunTileMeta, anim: number): void {
  const { width, height } = ctx.canvas
  const image = ctx.getImageData(0, 0, width, height)
  const data = image.data
  const factor = 0.90
  for (let frame = 0; frame < anim; frame++) {
    const left = frame * meta.w
    const right = left + meta.w - 1
    for (let y = 0; y < height; y+=2) {
      const offset = (y * width + right) * 4
      if (data[offset + 3] === 0) continue
      data[offset] = Math.round(data[offset]! * factor)
      data[offset + 1] = Math.round(data[offset + 1]! * factor)
      data[offset + 2] = Math.round(data[offset + 2]! * factor)
    }
    for (let x = left; x < right; x+=2) {
      const offset = ((height - 1) * width + x) * 4
      if (data[offset + 3] === 0) continue
      data[offset] = Math.round(data[offset]! * factor)
      data[offset + 1] = Math.round(data[offset + 1]! * factor)
      data[offset + 2] = Math.round(data[offset + 2]! * factor)
    }
  }
  ctx.putImageData(image, 0, 0)
}

function makeTextures(meta: CodefunTileMeta, image: CanvasImageSource, darkenGroundEdges: boolean): THREE.Texture[] {
  const count = Math.max(1, meta.variants || 1)
  const anim = Math.max(1, meta.anim || 1)
  const textures: THREE.Texture[] = []
  for (let variant = 0; variant < count; variant++) {
    const canvas = document.createElement('canvas')
    // Toutes les frames sont conservées côte à côte : l'animation avance par
    // `texture.offset.x`, sans reconstruire la texture.
    canvas.width = meta.w * anim
    canvas.height = meta.h
    const ctx = canvas.getContext('2d')
    if (!ctx) continue
    ctx.imageSmoothingEnabled = !PIXEL_ART
    ctx.drawImage(
      image,
      0,
      variant * meta.h,
      meta.w * anim,
      meta.h,
      0,
      0,
      meta.w * anim,
      meta.h,
    )
    if (darkenGroundEdges && meta.kind === 'ground') {
      darkenGroundTileEdges(ctx, meta, anim)
    }
    const texture = new THREE.CanvasTexture(canvas)
    texture.magFilter = PIXEL_ART ? THREE.NearestFilter : THREE.LinearFilter
    texture.minFilter = PIXEL_ART ? THREE.NearestFilter : THREE.LinearFilter
    texture.generateMipmaps = false
    texture.colorSpace = THREE.SRGBColorSpace
    if (anim > 1) {
      texture.wrapS = THREE.RepeatWrapping
      texture.repeat.set(1 / anim, 1)
    }
    textures.push(texture)
  }
  return textures
}

function makeShadowTexture(image: ImageBitmap): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D indisponible')
  context.drawImage(image, 0, 0)
  const texture = new THREE.CanvasTexture(canvas)
  texture.magFilter = PIXEL_ART ? THREE.NearestFilter : THREE.LinearFilter
  texture.minFilter = PIXEL_ART ? THREE.NearestFilter : THREE.LinearFilter
  texture.generateMipmaps = false
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/**
 * Construit les textures 3D depuis les ImageBitmap des tuiles déjà chargées.
 * Une texture par variante, avec toutes les frames d'animation dans la largeur.
 */
export async function buildTiles3D(
  tiles: CodefunTiles,
  options: Tiles3DOptions = {},
): Promise<Tile3DMap> {
  const map: Tile3DMap = new Map()
  const darkenGroundEdges = options.darkenGroundEdges !== false
  const wanted = options.tileIds ? new Set(options.tileIds) : null
  for (const tile of tiles.tiles.values()) {
    if (wanted && !wanted.has(tile.meta.id)) continue
    try {
      const image = tile.image
      const source = tile.meta.renderOps?.length
        ? applyFilterOpsToSheet(
            image,
            {
              w: tile.meta.w,
              h: tile.meta.h,
              anim: Math.max(1, tile.meta.anim),
              variants: Math.max(1, tile.meta.variants),
            },
            tile.meta.renderOps,
          )
        : image
      const shadowImage = tile.shadowImage ?? null
      map.set(tile.meta.id, {
        meta: tile.meta,
        textures: makeTextures(tile.meta, source, darkenGroundEdges),
        anchor: tile.anchor,
        orientation: tile.orientation,
        shadow: shadowImage
          ? {
              texture: makeShadowTexture(shadowImage),
              width: shadowImage.width,
              height: shadowImage.height,
            }
          : undefined,
      })
    } catch (error) {
      console.warn('[3d] tuile illisible', tile.meta.id, error)
    }
  }
  return map
}

/** Libère les textures d'une carte de tuiles 3D. */
export function disposeTiles3D(tiles: Tile3DMap): void {
  for (const tile of tiles.values()) {
    for (const texture of tile.textures) texture.dispose()
    tile.shadow?.texture.dispose()
  }
  tiles.clear()
}
