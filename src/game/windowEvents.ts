type WindowEventType = keyof WindowEventMap

interface WindowListener {
  type: WindowEventType
  listener: EventListener
  options?: boolean | AddEventListenerOptions
}

const listeners = new Set<WindowListener>()
let gameWindow: Window = window

function setGameWindow(win: Window): void {
  if (win === gameWindow) return
  for (const entry of listeners) {
    gameWindow.removeEventListener(entry.type, entry.listener, entry.options)
  }
  gameWindow = win
  for (const entry of listeners) {
    gameWindow.addEventListener(entry.type, entry.listener, entry.options)
  }
}

/**
 * Makes a window host some of the game UI (Document Picture-in-Picture).
 * Game listeners move to it so they keep working, and stop firing for the
 * original page (which is used by the IDE while the game floats).
 */
export function attachGameWindow(win: Window): () => void {
  if (win === window || win === gameWindow) return () => {}
  setGameWindow(win)
  return () => {
    if (gameWindow === win) setGameWindow(window)
  }
}

/** Registers a window event on the window currently hosting the game stage. */
export function onGameWindow<K extends keyof WindowEventMap>(
  type: K,
  listener: (event: WindowEventMap[K]) => void,
  options?: boolean | AddEventListenerOptions,
): () => void {
  const entry: WindowListener = {
    type,
    listener: listener as EventListener,
    options,
  }
  listeners.add(entry)
  gameWindow.addEventListener(type, entry.listener, options)
  return () => {
    listeners.delete(entry)
    gameWindow.removeEventListener(type, entry.listener, options)
  }
}

/** `instanceof HTMLElement` fails for elements living in another document. */
export function isDomElement(target: EventTarget | null): target is Element {
  return Boolean(target && typeof (target as Element).closest === 'function')
}
