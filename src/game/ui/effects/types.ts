import type { CustomVarDefinition } from '@/game/customVars'
import type { FilterOp, FilterPreviewRef } from '../../imageFilters'

/** Options communes à tous les effets plein écran. */
export interface EffectTarget {
  x: number
  y: number
  floor: number
  map?: string
  /** Hauteur de projection ; absent = au-dessus de la case. */
  z?: number
}

export interface EffectOptions {
  /** Durée totale en secondes ; remplace celle de l'asset. */
  duration?: number
  color?: string
  opacity?: number
  scale?: number
  /** `false` coupe le son de l'asset ; une chaîne force un autre asset audio. */
  sound?: string | false
  /** Position jeu ; quand présent l'effet est ancré à la case. */
  at?: EffectTarget
  /** Position vivante, pour un effet qui suit une entité. */
  follow?: () => EffectTarget | null
  /** Taille de pixel cible pour pixelate/depixelate. */
  pixelSize?: number
  /** Weather kind for the persistent `weather` effect. */
  type?: 'rain' | 'snow'
  /** Weather density for the persistent `weather` effect, from 0 to 1. */
  intensity?: number
}

export interface EffectSummary {
  id: string
  name: string
  kind: 'js' | 'image' | 'filter'
  duration: number
  frames?: number
  fps?: number
  loop?: boolean
  sound?: string
  url?: string
  builtin: boolean
  /** Effet à état : le bouton Arrêter appelle stop(id). */
  stoppable?: boolean
  /** Operations of a global image filter preset. */
  ops?: FilterOp[]
  /** Optional preview reference of a filter preset. */
  preview?: FilterPreviewRef
}

export interface CameraShakeSpec {
  duration: number
  amplitude: number
  frequency: number
}

export interface EffectHandle {
  stop(): void
}

export interface PlayAssetResult {
  sound: string | null
  cameraShake: CameraShakeSpec | null
  /** Permet d'arrêter une instance précise sans toucher aux autres. */
  handle?: EffectHandle | null
}

export interface EffectRect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Définition d'un effet. `t` vaut 0 au début et 1 à la fin.
 * Un asset image fournit son propre `render` ; un asset JS dessine directement.
 */
export interface EffectDefinition {
  duration: number
  sound?: string
  cameraShake?: Partial<CameraShakeSpec>
  render(ctx: CanvasRenderingContext2D, t: number, options: EffectOptions): void
  /** Appelé quand l'effet se termine ou est remplacé. */
  finish?(options: EffectOptions): void
  renderAt?(
    ctx: CanvasRenderingContext2D,
    t: number,
    options: EffectOptions,
    rect: EffectRect,
  ): void
}

/** Paramètre configurable d'un template d'effet JS. */
export interface EffectParamDefinition {
  definition: CustomVarDefinition
  defaultValue?: unknown
}

/** Effet JS prêt à enregistrer dans le gestionnaire d'effets. */
export interface BuiltinEffect {
  id: string
  definition: EffectDefinition
  summary?: Partial<EffectSummary>
  params?: EffectParamDefinition[]
}

export interface ProjectedEffectPoint {
  x: number
  y: number
  visible: boolean
}
