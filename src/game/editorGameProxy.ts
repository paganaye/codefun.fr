import type { GameHandle } from './game'
import type { MapDocument } from './mapDocument'

/**
 * The IDE edits a MapDocument owned by GameData. Runtime-only operations
 * (player position, scripts, audio, effects) still go to the running game.
 */
export function createEditorGameProxy(
  runtime: GameHandle,
  getDocument: () => MapDocument | null,
): GameHandle {
  return new Proxy(runtime, {
    get(target, property, receiver) {
      if (property === 'closeEditingMap') return async () => true
      if (typeof property === 'string' && property !== 'then') {
        const document = getDocument()
        if (document) {
          const value = (document as unknown as Record<string, unknown>)[property]
          if (typeof value === 'function') return value.bind(document)
        }
      }
      const value = Reflect.get(target, property, receiver)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}
