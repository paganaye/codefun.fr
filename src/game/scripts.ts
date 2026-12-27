import type { MapScriptEntry, GameMap } from './GameMap'
import { DEBUG } from '@/AppConsts'
import { sourceOccurrenceKey } from './i18n'
import type { GameScriptProgram, ScriptWorldManifest } from './api'
import {
  collectFunctions,
  interpretExpression,
  interpretFunction,
  interpretScript,
  parseScript,
  type ScriptAst,
  type ScriptFunction,
  type ScriptRuntime,
  type ScriptValue,
  type TileRef,
} from './scriptLanguage'

interface CompiledWorld {
  id: string
  libraries: Array<{ name: string; as: string }>
  /** Fonctions déclarées dans les scripts du monde. */
  ownFunctions: Map<string, ScriptFunction>
  /** Cache des fonctions visibles : propres + librairies atteignables. */
  visibleFunctions?: Map<string, ScriptFunction>
}

/** Compile et exécute les scripts d'un jeu et de ses librairies. */
export class ScriptRunner {
  private readonly scripts = new Map<MapScriptEntry, ScriptAst>()
  private readonly worlds = new Map<string, CompiledWorld>()
  private readonly functionOverrides = new Map<string, Map<string, ScriptFunction>>()
  private program: GameScriptProgram | null = null
  private functions = new Map<string, ScriptFunction>()
  private gameFunctions = new Map<string, ScriptFunction>()
  private mapFunctions = new Map<string, ScriptFunction>()
  private compileErrors: string[] = []
  private gameId = ''
  private mapId = ''
  private hookOrder: string[] = []

  /** Fournit les manifests des librairies atteignables avant `compile()`. */
  setProgram(program: GameScriptProgram | null): void {
    this.program = program
  }

  compile(map: GameMap, gameCode = ''): void {
    this.compileErrors = []
    this.gameId = map.data.game
    this.mapId = map.data.id
    this.scripts.clear()
    this.functions.clear()
    this.gameFunctions.clear()
    this.mapFunctions.clear()
    this.worlds.clear()

    const rootWorld = this.program?.worlds[this.gameId]
    const rootLibraries = rootWorld?.libraries ?? []
    const ownRoot = new Map<string, ScriptFunction>()
    this.gameFunctions = this.parseFunctions(gameCode, this.gameId, 'Game script', 'game')

    if (map.data.script) {
      this.mapFunctions = this.parseFunctions(
        map.data.script,
        this.gameId,
        `Map startup ${map.data.id}`,
        `map:${this.mapId}:startup`,
      )
    }

    // Les fonctions de jeu puis de carte puis de case restent visibles depuis
    // le monde racine, comme avant l'arrivée des librairies.
    for (const [name, fn] of this.gameFunctions) ownRoot.set(name, fn)
    for (const [name, fn] of this.mapFunctions) ownRoot.set(name, fn)

    for (const script of map.allScripts()) {
      try {
        const ast = parseScript(script.code)
        this.scripts.set(script, ast)
        const sourceKey = `map:${this.mapId}:cell:${script.at[0]},${script.at[1]},${script.floor ?? 0}:${script.on}`
        for (const [name, fn] of collectFunctions(ast)) {
          fn.moduleId = this.gameId
          fn.sourceKey = sourceKey
          ownRoot.set(name, fn)
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        this.compileErrors.push(
          `${script.on} ${script.at[0]},${script.at[1]},${script.floor ?? 0} : ${message}`,
        )
        console.error('Script invalide', script, error)
      }
    }

    this.worlds.set(this.gameId, {
      id: this.gameId,
      libraries: rootLibraries,
      ownFunctions: ownRoot,
    })

    const libraryWorlds = this.program?.worlds ?? {}
    for (const [worldId, manifest] of Object.entries(libraryWorlds)) {
      if (worldId === this.gameId) continue
      const own = this.parseFunctions(
        (manifest.script ?? []).join('\n'),
        worldId,
        `Library script ${worldId}`,
        `library:${worldId}`,
      )
      this.worlds.set(worldId, {
        id: worldId,
        libraries: manifest.libraries ?? [],
        ownFunctions: own,
      })
    }

    // Une librairie déclarée mais absente du programme reste visible comme
    // monde vide : ses appels échoueront explicitement à la résolution.
    for (const world of [...this.worlds.values()]) {
      for (const ref of world.libraries) {
        if (!this.worlds.has(ref.name)) {
          this.worlds.set(ref.name, {
            id: ref.name,
            libraries: [],
            ownFunctions: new Map(),
          })
        }
      }
    }

    for (const [worldId, overrides] of this.functionOverrides) {
      const world = this.worlds.get(worldId)
      if (!world) continue
      for (const [name, fn] of overrides) {
        if (world.ownFunctions.has(name)) world.ownFunctions.set(name, fn)
      }
    }

    this.functions = this.visibleFunctions(this.gameId)
    this.hookOrder = this.computeHookOrder()
  }

  private parseFunctions(
    source: string,
    moduleId: string,
    label: string,
    sourceKey = '',
  ): Map<string, ScriptFunction> {
    const result = new Map<string, ScriptFunction>()
    if (!source.trim()) return result
    try {
      const ast = parseScript(source)
      for (const [name, fn] of collectFunctions(ast)) {
        fn.moduleId = moduleId
        if (sourceKey) fn.sourceKey = sourceKey
        result.set(name, fn)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.compileErrors.push(`${label} : ${message}`)
      console.error(`${label} invalide`, error)
    }
    return result
  }

  /** Ordre déterministe des hooks : dépendances d'abord, puis le jeu. */
  private computeHookOrder(): string[] {
    const order: string[] = []
    const seen = new Set<string>()
    const visit = (worldId: string): void => {
      if (seen.has(worldId)) return
      seen.add(worldId)
      const world = this.worlds.get(worldId)
      for (const ref of world?.libraries ?? []) visit(ref.name)
      order.push(worldId)
    }
    visit(this.gameId)
    return order
  }

  /**
   * Fonctions visibles depuis un monde : les siennes, puis celles de ses
   * librairies et de leurs propres librairies, récursivement, sans doublon.
   */
  private visibleFunctions(worldId: string): Map<string, ScriptFunction> {
    const world = this.worlds.get(worldId)
    if (!world) return new Map()
    if (world.visibleFunctions) return world.visibleFunctions
    return this.rebuildVisibleFunctions(worldId, new Set())
  }

  /** Recalcule en place les fonctions visibles d'un monde et de sa chaîne. */
  private rebuildVisibleFunctions(
    worldId: string,
    visiting: Set<string>,
  ): Map<string, ScriptFunction> {
    const world = this.worlds.get(worldId)
    if (!world) return new Map()
    let visible = world.visibleFunctions
    if (!visible) {
      visible = new Map()
      world.visibleFunctions = visible
    }
    if (visiting.has(worldId)) return visible
    visiting.add(worldId)
    visible.clear()
    for (const [name, fn] of world.ownFunctions) visible.set(name, fn)
    for (const ref of world.libraries) {
      const libraryVisible = this.rebuildVisibleFunctions(ref.name, visiting)
      for (const [name, fn] of libraryVisible) {
        if (!visible.has(name)) visible.set(name, fn)
      }
    }
    visiting.delete(worldId)
    return visible
  }

  /**
   * Replaces a library function for the current session only. The override is
   * kept across recompiles and applied to every world that can see the library.
   */
  setFunctionOverride(worldId: string, name: string, fn: ScriptFunction): void {
    const world = this.worlds.get(worldId)
    if (!world || !world.ownFunctions.has(name)) {
      throw new Error(`Unknown library function: ${name}`)
    }
    let overrides = this.functionOverrides.get(worldId)
    if (!overrides) {
      overrides = new Map()
      this.functionOverrides.set(worldId, overrides)
    }
    overrides.set(name, fn)
    world.ownFunctions.set(name, fn)
    for (const target of this.worlds.values()) {
      if (!target.visibleFunctions) continue
      this.rebuildVisibleFunctions(target.id, new Set())
    }
  }

  /** Erreurs de parsing accumulées par le dernier compile(). */
  getCompileErrors(): string[] {
    return this.compileErrors
  }

  /** Fonctions communes utilisables dans les dialogues et scripts de case. */
  getFunctions(): Map<string, ScriptFunction> {
    return this.functions
  }

  /** Fonctions visibles depuis un monde : les siennes puis ses librairies. */
  getVisibleFunctionsForWorld(worldId: string): Map<string, ScriptFunction> {
    return this.visibleFunctions(worldId)
  }

  /** True when the game or current map declares a global function with this name. */
  hasFunction(name: string): boolean {
    return this.functions.has(name)
  }

  /** Evaluates a standalone expression in the root world runtime. */
  async runExpression(source: string, api: ScriptRuntime): Promise<unknown> {
    const runtime = {
      ...(api.forWorld?.(this.gameId) ?? api),
      breakpointKey: 'expression',
      manual: true,
    }
    return interpretExpression(
      source,
      this.withTranslationContext(runtime, `${this.gameId}/game`),
      this.visibleFunctions(this.gameId),
    )
  }

  /**
   * Runs a global function declared by the game or current map.
   * Returns false when the function does not exist.
   */
  async runFunction(
    name: string,
    api: ScriptRuntime,
    args: ScriptValue[] = [],
  ): Promise<boolean> {
    const fn = this.functions.get(name)
    if (!fn) return false
    const owner = this.mapFunctions.get(name) === fn
      ? `${this.gameId}/${this.mapId}/map`
      : `${this.gameId}/game`
    const runtime = api.forWorld?.(this.gameId) ?? api
    await interpretFunction(
      fn,
      this.withTranslationContext(runtime, owner),
      args as Array<ScriptValue | TileRef>,
      this.visibleFunctions(this.gameId),
    )
    return true
  }

  /** Fonction déclarée directement par un monde, sans fallback. */
  getOwnFunctionForWorld(worldId: string, name: string): ScriptFunction | undefined {
    return this.worlds.get(worldId)?.ownFunctions.get(name)
  }

  private withTranslationContext(api: ScriptRuntime, owner: string): ScriptRuntime {
    const translate = api.translate
    if (!translate) return api
    return {
      ...api,
      translate: (text, key, occurrenceStart) =>
        translate(text, key ?? (occurrenceStart === undefined ? undefined : sourceOccurrenceKey(owner, occurrenceStart, text))),
    }
  }

  async runHook(
    name: 'on_enter_game' | 'on_enter_map' | 'on_event',
    api: ScriptRuntime,
    args: ScriptValue[] = [],
  ): Promise<void> {
    for (const worldId of this.hookOrder) {
      const fn = worldId === this.gameId
        ? (this.gameFunctions.get(name) ?? this.mapFunctions.get(name))
        : this.worlds.get(worldId)?.ownFunctions.get(name)
      if (!fn) continue
      if (DEBUG.SCRIPTS) {
        console.log('[debug][script] runHook', { name, world: worldId, game: this.gameId, map: this.mapId })
      }
      const owner = name === 'on_enter_map'
        ? `${worldId}/${this.mapId}/map`
        : `${worldId}/game`
      const runtime = api.forWorld?.(worldId) ?? api
      await interpretFunction(
        fn,
        this.withTranslationContext(runtime, owner),
        args as Array<ScriptValue | TileRef>,
        this.visibleFunctions(worldId),
      )
    }
  }

  async run(script: MapScriptEntry, api: ScriptRuntime): Promise<void> {
    const ast = this.scripts.get(script)
    if (!ast) return
    const owner = `${this.gameId}/${this.mapId}/cell/${script.at[0]},${script.at[1]},${script.floor ?? 0}/${script.on}`
    const preview = script.code.replace(/\s+/g, ' ').trim()
    const startedAt = performance.now()
    if (DEBUG.SCRIPTS) {
      console.log('[debug][script] run', {
        owner,
        on: script.on,
        x: script.at[0],
        y: script.at[1],
        floor: script.floor ?? 0,
        code: preview.length > 140 ? `${preview.slice(0, 137)}...` : preview,
      })
    }
    const runtime = {
      ...(api.forWorld?.(this.gameId) ?? api),
      breakpointKey: `map:${this.mapId}:cell:${script.at[0]},${script.at[1]},${script.floor ?? 0}:${script.on}`,
    }
    await interpretScript(ast, this.withTranslationContext(runtime, owner), {
      tile: { x: script.at[0], y: script.at[1], floor: script.floor ?? 0 },
      functions: this.visibleFunctions(this.gameId),
    })
    if (DEBUG.SCRIPTS) {
      console.log('[debug][script] done', {
        owner,
        ms: Math.round(performance.now() - startedAt),
      })
    }
  }
}

export type { ScriptWorldManifest }
