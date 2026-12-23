import type { AudioManager, AudioVolumes } from './audio'
import type { GameMap } from './GameMap'
import { GameData } from './gameData'
import type { EffectHandle, EffectTarget } from './ui/effects/types'
import type { Game3D } from './render/three/game3d'
import type { ScreenEffects } from './ui/screenEffects'

export interface AudioRuntimeHost {
  audio: AudioManager
  screenEffects: ScreenEffects
  map: GameMap
  getGame3d: () => Game3D
  startCameraShake: (shake: { duration: number; amplitude: number; frequency: number }) => void
  onVolumesChange?: (volumes: AudioVolumes) => void
}

export function createAudioRuntime(host: AudioRuntimeHost) {
  const updateAudioVolumes = (volumes: Partial<AudioVolumes>): void => {
    host.audio.setVolumes(volumes)
    host.onVolumesChange?.(host.audio.getVolumes())
  }
  function playAssetAt(
    tile: EffectTarget,
    id: string,
    assetOptions?: Record<string, unknown>,
    follow?: () => EffectTarget | null,
  ): EffectHandle | null {
    if (!host.screenEffects.has(id)) {
      console.warn(`[assets] play : effet inconnu « ${id} »`)
      return null
    }
    const gameEffect = host.screenEffects.getGameEffect(id)
    if (gameEffect?.image.complete && gameEffect.image.naturalWidth > 0) {
      const gameEffectId = host.getGame3d().addGameEffect({
        image: gameEffect.image,
        frames: gameEffect.frames,
        frameWidth: gameEffect.frameWidth,
        frameHeight: gameEffect.frameHeight,
        frameRows: gameEffect.frameRows,
        frameRow: gameEffect.frameRow,
        duration:
          typeof assetOptions?.duration === 'number'
            ? assetOptions.duration
            : gameEffect.duration,
        fps: gameEffect.fps,
        loop: gameEffect.loop,
        x: tile.x,
        y: tile.y,
        floor: tile.floor,
        follow,
        scale: typeof assetOptions?.scale === 'number' ? assetOptions.scale : 1,
      })
      if (typeof assetOptions?.sound === 'string') host.audio.play(assetOptions.sound)
      else if (assetOptions?.sound !== false && gameEffect.sound) host.audio.play(gameEffect.sound)
      if (gameEffect.cameraShake) {
        host.startCameraShake({
          duration: gameEffect.cameraShake.duration ?? 0.4,
          amplitude: gameEffect.cameraShake.amplitude ?? Math.PI / 36,
          frequency: gameEffect.cameraShake.frequency ?? 20,
        })
      }
      return { stop: () => host.getGame3d().removeGameEffect(gameEffectId) }
    }
    // Repli 2D pour les effets JS ou une image pas encore chargée.
    const result = host.screenEffects.playAt(
      {
        x: tile.x,
        y: tile.y,
        floor: tile.floor,
        map: tile.map,
        ...(tile.z === undefined ? {} : { z: tile.z }),
      },
      id,
      { ...assetOptions, follow } as Record<string, unknown>,
    )
    if (result.sound) host.audio.play(result.sound)
    if (result.cameraShake) host.startCameraShake(result.cameraShake)
    return result.handle ?? null
  }

  function playAssetFollowing(
    id: string,
    assetOptions: Record<string, unknown> | undefined,
    follow: () => EffectTarget | null,
  ): void {
    const target = follow()
    if (!target) return
    playAssetAt(target, id, assetOptions, follow)
  }

  function stopAsset(id?: string, assetOptions?: Record<string, unknown>): void {
    if (!id) {
      host.audio.stop()
      host.screenEffects.clear()
      return
    }
    if (host.audio.has(id)) {
      host.audio.stop(id, {
        fadeOut:
          typeof assetOptions?.fadeOut === 'number' ? assetOptions.fadeOut : undefined,
      })
      return
    }
    host.screenEffects.stop(id, assetOptions)
  }

  function playAsset(
    id: string,
    assetOptions?: number | Record<string, unknown>,
  ): void {
    const volume =
      typeof assetOptions === 'number'
        ? assetOptions
        : typeof assetOptions?.volume === 'number'
          ? assetOptions.volume
          : undefined
    const rate = (() => {
      if (!assetOptions || typeof assetOptions !== 'object') return undefined
      if (typeof assetOptions.pitch === 'number' && Number.isFinite(assetOptions.pitch) && assetOptions.pitch > 0) {
        return assetOptions.pitch
      }
      if (typeof assetOptions.semitone === 'number' && Number.isFinite(assetOptions.semitone)) {
        return 2 ** (assetOptions.semitone / 12)
      }
      return undefined
    })()
    const audioOptions = {
      sustain: typeof assetOptions === 'object' && assetOptions !== null && assetOptions.sustain === true,
      loop:
        typeof assetOptions === 'object' && assetOptions !== null && typeof assetOptions.loop === 'boolean'
          ? assetOptions.loop
          : undefined,
      fadeIn:
        typeof assetOptions === 'object' &&
        assetOptions !== null &&
        typeof assetOptions.fadeIn === 'number'
          ? assetOptions.fadeIn
          : undefined,
    }
    if (host.audio.has(id)) {
      host.audio.play(id, volume, rate, audioOptions)
      return
    }
    if (host.screenEffects.has(id)) {
      const options =
        assetOptions && typeof assetOptions === 'object' ? assetOptions : undefined
      const result = host.screenEffects.play(id, options)
      if (result.sound) host.audio.play(result.sound, volume, rate)
      if (result.cameraShake) host.startCameraShake(result.cameraShake)
      return
    }
    // Repli si l'effet n'était pas présent au chargement de la gameData.
    void GameData.loadEffectsFor(host.map.data.game).then((effects) => {
      const effect = effects?.find((item) => item.id === id)
      if (!effect) {
        console.warn(`[assets] play : asset inconnu « ${id} »`)
        return
      }
      host.screenEffects.registerGameEffect(effect)
      const options =
        assetOptions && typeof assetOptions === 'object' ? assetOptions : undefined
      const result = host.screenEffects.play(id, options)
      if (result.sound) host.audio.play(result.sound, volume, rate)
      if (result.cameraShake) host.startCameraShake(result.cameraShake)
    })
  }

  return { updateAudioVolumes, playAssetAt, playAssetFollowing, stopAsset, playAsset }
}
