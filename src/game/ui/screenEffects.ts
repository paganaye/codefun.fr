import type { GameEffectAsset } from '../api'
import { VIEW_H, VIEW_W } from '@/AppConsts'
import { dustEffect } from './effects/dust'
import { explosionEffect } from './effects/explosion'
import { FadeEffect, fadeSummary } from './effects/fade'
import { flashEffect } from './effects/flash'
import { createImageEffect } from './effects/image'
import { createDepixelateEffect, createPixelateEffect } from './effects/pixelate'
import { selectionEffect } from './effects/selection'
import { TintEffect } from './effects/tint'
import { WeatherEffect, type WeatherType } from './effects/weather'
import type {
  CameraShakeSpec,
  EffectDefinition,
  EffectOptions,
  EffectSummary,
  EffectTarget,
  PlayAssetResult,
  ProjectedEffectPoint,
} from './effects/types'

export interface GameEffectInfo {
  image: HTMLImageElement
  frames: number
  frameWidth: number
  frameHeight: number
  frameRows: number
  frameRow: number
  duration: number
  fps?: number
  loop?: boolean
  sound?: string
  cameraShake?: Partial<CameraShakeSpec>
}

interface EffectInstance {
  instanceId: number
  id: string
  definition: EffectDefinition
  options: EffectOptions
  duration: number
  elapsed: number
}

/**
 * Calque plein écran pour les animations/effets qui ne dépendent pas de la
 * profondeur du jeu. Il est au-dessus du rendu 3D et sous les labels jeu
 * et l'UI.
 */
export class ScreenEffects {
  readonly view: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly definitions = new Map<string, EffectDefinition>()
  private readonly templates = new Map<
    string,
    { definition: EffectDefinition; summary?: Partial<EffectSummary> }
  >()
  private readonly summaries = new Map<string, EffectSummary>()
  private readonly gameEffectInfos = new Map<string, GameEffectInfo>()
  private readonly effectParams = new Map<string, Partial<EffectOptions>>()
  private readonly instances: EffectInstance[] = []
  private nextInstanceId = 1
  private readonly fade = new FadeEffect()
  private readonly tint = new TintEffect()
  private readonly weather = new WeatherEffect()
  private projector: ((target: EffectTarget) => ProjectedEffectPoint | null) | null = null
  private pixelationHandler: ((size: number) => void) | null = null

  constructor(
    host: HTMLElement,
    private readonly gameId: string,
    gameEffects: GameEffectAsset[] = [],
  ) {
    this.view = document.createElement('canvas')
    this.view.id = 'game-fx-canvas'
    this.view.width = VIEW_W
    this.view.height = VIEW_H
    this.view.style.cssText = [
      'position:absolute',
      'inset:0',
      'width:100%',
      'height:100%',
      'z-index:3',
      'pointer-events:none',
      'image-rendering:pixelated',
      'display:none',
    ].join(';')
    host.appendChild(this.view)

    const ctx = this.view.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D unavailable for screen effects')
    this.ctx = ctx
    this.registerBuiltinTemplates()
    for (const effect of gameEffects) this.registerGameEffect(effect)
  }

  resize(width: number, height: number): void {
    if (this.view.width === width && this.view.height === height) return
    this.view.width = width
    this.view.height = height
  }

  /** Enregistre un asset d'effet JS. */
  register(id: string, definition: EffectDefinition, summary?: Partial<EffectSummary>): void {
    this.definitions.set(id, definition)
    this.summaries.set(id, {
      id,
      name: summary?.name ?? id,
      kind: 'js',
      duration: definition.duration,
      builtin: true,
      ...summary,
    })
  }

  has(id: string): boolean {
    return (
      id === 'fade' ||
      id === 'fadeOut' ||
      id === 'fadeIn' ||
      id === 'pixelate' ||
      id === 'screen-tint' ||
      id === 'weather' ||
      this.definitions.has(id)
    )
  }

  /** Projection jeu → écran, branchée sur la caméra Three.js. */
  setProjector(projector: (target: EffectTarget) => ProjectedEffectPoint | null): void {
    this.projector = projector
  }

  /** Branche la pixelisation du rendu Three.js. */
  setGamePixelationHandler(handler: (size: number) => void): void {
    this.pixelationHandler = handler
  }

  /** Image et métadonnées d'un effet jeu, pour le rendu Three.js. */
  getGameEffect(id: string): GameEffectInfo | null {
    return this.gameEffectInfos.get(id) ?? null
  }

  /** Enregistre un effet du jeu découvert après la construction du calque. */
  registerGameEffect(effect: GameEffectAsset): void {
    if (this.definitions.has(effect.id)) return
    if (effect.kind === 'filter') {
      this.summaries.set(effect.id, {
        id: effect.id,
        name: effect.name,
        kind: 'filter',
        duration: 0,
        builtin: false,
        ops: effect.ops ? [...effect.ops] : [],
        ...(effect.preview ? { preview: { ...effect.preview } } : {}),
      })
      return
    }
    if (effect.kind === 'js') {
      if (effect.params) {
        this.effectParams.set(effect.id, { ...(effect.params as Partial<EffectOptions>) })
      }
      if (effect.id === 'fade' || effect.preset === 'fade') {
        this.summaries.set(effect.id, {
          id: effect.id,
          name: effect.name,
          kind: 'js',
          duration: effect.duration,
          builtin: false,
          stoppable: true,
          ...(effect.sound ? { sound: effect.sound } : {}),
        })
        return
      }
      const template = effect.preset ? this.templates.get(effect.preset) : undefined
      if (!template) return
      this.register(
        effect.id,
        {
          ...template.definition,
          duration: effect.duration,
          ...(effect.sound ? { sound: effect.sound } : {}),
          ...(effect.cameraShake ? { cameraShake: effect.cameraShake } : {}),
        },
        {
          id: effect.id,
          name: effect.name,
          kind: 'js',
          duration: effect.duration,
          builtin: false,
          ...(effect.sound ? { sound: effect.sound } : {}),
          ...(template.summary?.stoppable ? { stoppable: true } : {}),
        },
      )
      return
    }
    this.registerImageEffect(effect)
  }

  /** Retire un effet du jeu supprimé de l'éditeur. */
  unregisterGameEffect(id: string): void {
    const summary = this.summaries.get(id)
    if (!summary || summary.builtin) return
    this.summaries.delete(id)
    this.definitions.delete(id)
    this.gameEffectInfos.delete(id)
    this.effectParams.delete(id)
  }

  /** Joue un effet ancré à une case du jeu. */
  playAt(target: EffectTarget, id: string, options: EffectOptions = {}): PlayAssetResult {
    return this.play(id, { ...options, at: target })
  }

  /** Liste les effets disponibles pour l'onglet Ressources. */
  list(): EffectSummary[] {
    return [...this.summaries.values()].sort((left, right) => {
      if (left.builtin !== right.builtin) return left.builtin ? 1 : -1
      return left.name.localeCompare(right.name)
    })
  }

  /**
   * Lance un effet one-shot. Sans `duration`, la durée de l'asset est utilisée.
   * Plusieurs instances du même effet peuvent se superposer.
   */
  play(id: string, options: EffectOptions = {}): PlayAssetResult {
    if (id === 'screen-tint') {
      this.tint.set(
        options.color ?? '#000000',
        typeof options.opacity === 'number' ? options.opacity : 0.35,
        options.duration ?? 0.5,
      )
      this.refreshVisibility()
      return { sound: null, cameraShake: null }
    }
    if (id === 'weather') {
      const type: WeatherType = options.type === 'snow' ? 'snow' : 'rain'
      this.weather.play(
        type,
        typeof options.intensity === 'number' ? options.intensity : 0.6,
        options.color ?? null,
        options.duration ?? 0,
      )
      this.refreshVisibility()
      return { sound: null, cameraShake: null }
    }
    // Les fondus sont des effets persistants : on ne les traite pas comme
    // des instances one-shot. `fade` est l'alias play/stop moderne.
    if (id === 'fade' || id === 'fadeOut') {
      void this.fadeOut(options.duration ?? 0.5, { color: options.color })
      return { sound: null, cameraShake: null }
    }
    if (id === 'fadeIn') {
      void this.fadeIn(options.duration ?? 0.5, { color: options.color })
      return { sound: null, cameraShake: null }
    }
    const definition = this.definitions.get(id)
    if (!definition) {
      console.warn(`[effets] asset inconnu : ${id}`)
      return { sound: null, cameraShake: null }
    }
    const playOptions: EffectOptions = { ...(this.effectParams.get(id) ?? {}), ...options }
    const duration = Math.max(0, playOptions.duration ?? definition.duration)
    if (duration <= 0) return { sound: null, cameraShake: null }
    const instanceId = this.nextInstanceId++
    this.instances.push({
      instanceId,
      id,
      definition,
      options: playOptions,
      duration,
      elapsed: 0,
    })
    this.view.style.display = 'block'
    const sound =
      playOptions.sound === false
        ? null
        : typeof playOptions.sound === 'string'
          ? playOptions.sound
          : (definition.sound ?? null)
    const shake = definition.cameraShake
    return {
      sound,
      cameraShake: shake
        ? {
            duration: shake.duration ?? 0.4,
            amplitude: shake.amplitude ?? Math.PI / 36,
            frequency: shake.frequency ?? 20,
          }
        : null,
      handle: { stop: () => this.stopInstance(instanceId) },
    }
  }

  private stopInstance(instanceId: number): void {
    const index = this.instances.findIndex((instance) => instance.instanceId === instanceId)
    if (index < 0) return
    const instance = this.instances[index]!
    instance.definition.finish?.(instance.options)
    this.instances.splice(index, 1)
    this.refreshVisibility()
  }

  /** Fondu vers une couleur opaque ; la promesse finit quand l'écran est plein. */
  fadeOut(duration = 0.5, options: { color?: string } = {}): Promise<void> {
    this.view.style.display = 'block'
    return this.fade.fadeOut(duration, options)
  }

  /** Fondu depuis la couleur courante vers le jeu visible. */
  fadeIn(duration = 0.5, options: { color?: string } = {}): Promise<void> {
    this.view.style.display = 'block'
    return this.fade.fadeIn(duration, options)
  }

  /** Arrête un effet nommé. Sans id, coupe tous les effets. */
  stop(id?: string, options: EffectOptions = {}): void {
    if (!id) {
      this.clear()
      return
    }
    if (id === 'fade' || id === 'fadeOut' || id === 'fadeIn') {
      void this.fadeIn(options.duration ?? 0.5, { color: options.color })
      return
    }
    if (id === 'screen-tint') {
      this.tint.stop(options.duration ?? 0.5)
      this.refreshVisibility()
      return
    }
    if (id === 'weather') {
      this.weather.stop(options.duration ?? 0)
      this.refreshVisibility()
      return
    }
    if (id === 'pixelate' || id === 'pixelateOut') {
      this.play('depixelate', options)
      return
    }
    for (let index = this.instances.length - 1; index >= 0; index--) {
      const instance = this.instances[index]!
      if (instance.id !== id) continue
      instance.definition.finish?.(instance.options)
      this.instances.splice(index, 1)
    }
    this.refreshVisibility()
  }

  /** Fait avancer les instances et le fondu. Appelé chaque frame par le jeu. */
  update(dt: number): void {
    for (const instance of this.instances) instance.elapsed += dt
    for (let index = this.instances.length - 1; index >= 0; index--) {
      const instance = this.instances[index]!
      if (instance.elapsed >= instance.duration) {
        instance.definition.finish?.(instance.options)
        this.instances.splice(index, 1)
      }
    }
    this.fade.update(dt)
    this.tint.update(dt)
    this.weather.update(dt)
    this.refreshVisibility()
  }

  /** Redessine le calque. Les effets sont indépendants du jeu. */
  render(): void {
    this.ctx.clearRect(0, 0, VIEW_W, VIEW_H)
    for (const instance of this.instances) {
      const t = Math.min(1, instance.elapsed / instance.duration)
      this.ctx.globalAlpha = 1
      const follow = instance.options.follow
      const target = follow ? follow() : instance.options.at
      // Une entité suivie peut disparaître (changement de carte, PNJ déchargé).
      // Dans ce cas on n'affiche pas l'effet au centre de l'écran.
      if (follow && !target) continue
      if (target) {
        if (!this.projector || !instance.definition.renderAt) continue
        const point = this.projector(target)
        if (!point?.visible) continue
        const scale = Math.max(0.05, instance.options.scale ?? 1)
        const size = 48 * scale
        instance.definition.renderAt(this.ctx, t, instance.options, {
          x: point.x - size / 2,
          y: point.y - size,
          w: size,
          h: size,
        })
      } else {
        instance.definition.render(this.ctx, t, instance.options)
      }
    }
    this.tint.render(this.ctx)
    this.weather.render(this.ctx)
    this.fade.render(this.ctx)
    this.ctx.globalAlpha = 1
  }

  /** Retire les effets one-shot sans toucher au fondu en cours. */
  clearInstances(): void {
    for (const instance of this.instances) {
      instance.definition.finish?.(instance.options)
    }
    this.instances.length = 0
    this.ctx.clearRect(0, 0, VIEW_W, VIEW_H)
    this.refreshVisibility()
  }

  /** Coupe immédiatement tous les effets et fondus (changement de carte, arrêt). */
  clear(): void {
    this.fade.clear()
    this.tint.clear()
    this.weather.clear()
    this.instances.length = 0
    this.ctx.clearRect(0, 0, VIEW_W, VIEW_H)
    this.view.style.display = 'none'
  }

  destroy(): void {
    this.clear()
    this.definitions.clear()
    this.summaries.clear()
    this.effectParams.clear()
    this.view.remove()
  }

  private refreshVisibility(): void {
    const visible =
      this.instances.length > 0 ||
      this.fade.opacity > 0 ||
      this.tint.active ||
      this.weather.active
    this.view.style.display = visible ? 'block' : 'none'
  }

  private registerImageEffect(effect: GameEffectAsset): void {
    const registration = createImageEffect(this.gameId, effect)
    this.gameEffectInfos.set(effect.id, {
      image: registration.image,
      frames: effect.frames ?? 1,
      frameWidth: effect.frameWidth ?? 1,
      frameHeight: effect.frameHeight ?? 1,
      frameRows: Math.max(1, effect.sourceVariants ?? 1),
      frameRow: Math.max(0, effect.sourceVariant ?? 0),
      duration: effect.duration,
      fps: effect.fps,
      loop: effect.loop,
      sound: effect.sound,
      cameraShake: effect.cameraShake,
    })
    this.register(effect.id, registration.definition, registration.summary)
  }

  /** Les implémentations JS restent en code ; les assets JSON les instancient. */
  private registerBuiltinTemplates(): void {
    this.templates.set('fade', {
      definition: { duration: fadeSummary.duration ?? 0.5, render() {} },
      summary: fadeSummary,
    })
    const setPixelation = (size: number): void => this.pixelationHandler?.(size)
    const templates = [
      createPixelateEffect(setPixelation),
      createDepixelateEffect(setPixelation),
      flashEffect,
      dustEffect,
      explosionEffect,
      selectionEffect,
    ]
    for (const effect of templates) {
      this.templates.set(effect.id, {
        definition: effect.definition,
        summary: effect.summary,
      })
    }
  }
}

/** Summaries used by the IDE without creating a live gameplay effects layer. */
export function summarizeGameEffects(
  gameId: string,
  effects: GameEffectAsset[],
): EffectSummary[] {
  const host = document.createElement('div')
  const layer = new ScreenEffects(host, gameId, effects)
  const summaries = layer.list()
  layer.destroy()
  return summaries
}
