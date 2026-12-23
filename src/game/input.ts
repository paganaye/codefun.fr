import { isDomElement, onGameWindow } from './windowEvents'

/** Actions logiques, indépendantes des touches (AZERTY/QWERTY). */
export type Action =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'interact'
  | 'inventory'
  | 'editor'
  | 'cancel'
  | 'chat'
  | 'slash'

const BINDINGS: Record<string, Action | Action[]> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Enter: ['interact', 'chat'],
  NumpadEnter: ['interact', 'chat'],
  Space: 'interact',
  KeyE: 'interact',
  Slash: 'slash',
  NumpadDivide: 'slash',
  KeyI: 'inventory',
  KeyP: 'editor',
  Escape: 'cancel',
}

const PREVENT_DEFAULT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'])

function isTextEntry(target: EventTarget | null): boolean {
  if (!isDomElement(target)) return false
  return Boolean(target.closest('input, textarea, select, button, [contenteditable="true"]'))
}

export class Input {
  private readonly down = new Set<Action>()
  private readonly pressed = new Set<Action>()
  private readonly cleanups: Array<() => void> = []
  private enabled = true

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (!enabled) this.reset()
  }

  /** Actions logiques d'un événement clavier (une touche peut en déclencher plusieurs). */
  private actionsFor(event: KeyboardEvent): Action[] {
    const mapped = BINDINGS[event.code]
    const actions = mapped === undefined ? [] : Array.isArray(mapped) ? [...mapped] : [mapped]
    // Sur un clavier non-QWERTY, la touche « / » peut avoir un autre code.
    if (event.key === '/' && !actions.includes('slash')) actions.push('slash')
    return actions
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.enabled || isTextEntry(event.target)) return
    const actions = this.actionsFor(event)
    if (!actions.length) return
    if (PREVENT_DEFAULT.has(event.code)) event.preventDefault()
    if (event.repeat) return
    for (const action of actions) {
      if (!this.down.has(action)) this.pressed.add(action)
      this.down.add(action)
    }
  }

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (!this.enabled || isTextEntry(event.target)) return
    for (const action of this.actionsFor(event)) this.down.delete(action)
  }

  private readonly onBlur = (): void => {
    this.down.clear()
    this.pressed.clear()
  }

  constructor() {
    this.cleanups.push(
      onGameWindow('keydown', this.onKeyDown),
      onGameWindow('keyup', this.onKeyUp),
      onGameWindow('blur', this.onBlur),
    )
  }

  isDown(action: Action): boolean {
    return this.down.has(action)
  }

  wasPressed(action: Action): boolean {
    return this.pressed.has(action)
  }

  /** Appelé en fin de frame : les « pressed » ne vivent qu'un tick. */
  endFrame(): void {
    this.pressed.clear()
  }

  /** Oublie les touches tenues (ouverture d'un éditeur, blur). */
  reset(): void {
    this.down.clear()
    this.pressed.clear()
  }

  destroy(): void {
    for (const cleanup of this.cleanups.splice(0)) cleanup()
  }
}
