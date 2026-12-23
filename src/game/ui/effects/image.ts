import { gameEffectUrl, gameImageAssetUrl, type GameEffectAsset } from '../../api'
import { VIEW_H, VIEW_W } from '@/AppConsts'
import type { EffectDefinition, EffectSummary } from './types'

export interface ImageEffectRegistration {
  image: HTMLImageElement
  definition: EffectDefinition
  summary: EffectSummary
}

/** Crée l'effet canvas d'un asset image et son résumé pour l'onglet Ressources. */
export function createImageEffect(
  gameId: string,
  effect: GameEffectAsset,
): ImageEffectRegistration {
  const image = new Image()
  image.decoding = 'async'
  const sourceUrl = effect.sourceAsset
    ? gameImageAssetUrl(gameId, effect.sourceAsset)
    : gameEffectUrl(gameId, effect.id)
  image.src = sourceUrl
  const frameWidth = effect.frameWidth ?? 1
  const frameHeight = effect.frameHeight ?? 1
  const sourceVariant = Math.max(0, effect.sourceVariant ?? 0)

  return {
    image,
    definition: {
      duration: effect.duration,
      sound: effect.sound,
      cameraShake: effect.cameraShake,
      render(ctx, t) {
        if (!image.complete || image.naturalWidth <= 0) return
        const frames = Math.max(1, effect.frames ?? 1)
        const frame = Math.min(frames - 1, Math.floor(t * frames))
        ctx.drawImage(
          image,
          frame * frameWidth,
          sourceVariant * frameHeight,
          frameWidth,
          frameHeight,
          0,
          0,
          VIEW_W,
          VIEW_H,
        )
      },
      renderAt(ctx, t, _options, rect) {
        if (!image.complete || image.naturalWidth <= 0) return
        const frames = Math.max(1, effect.frames ?? 1)
        const frame = Math.min(frames - 1, Math.floor(t * frames))
        ctx.drawImage(
          image,
          frame * frameWidth,
          sourceVariant * frameHeight,
          frameWidth,
          frameHeight,
          rect.x,
          rect.y,
          rect.w,
          rect.h,
        )
      },
    },
    summary: {
      id: effect.id,
      name: effect.name,
      kind: 'image',
      duration: effect.duration,
      frames: effect.frames,
      fps: effect.fps,
      loop: effect.loop,
      sound: effect.sound,
      url: sourceUrl,
      builtin: false,
    },
  }
}
