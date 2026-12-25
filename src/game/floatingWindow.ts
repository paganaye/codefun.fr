import { DEBUG, GAME_FONT, GAME_FONT_FILE, SCREEN_VIEW_H, SCREEN_VIEW_W } from '@/AppConsts'
import { ensureAdvanceArrowStyle } from './ui/arrow'

interface DocumentPictureInPicture {
  requestWindow(options?: {
    width?: number
    height?: number
    disallowReturnToOpener?: boolean
    preferInitialWindowPlacement?: boolean
  }): Promise<Window>
}

export interface FloatingWindowOptions {
  stage: HTMLElement
  host: HTMLElement
  onEnter?: (window: Window) => void
  onLeave?: (window: Window) => void
}

export interface FloatingWindowController {
  readonly supported: boolean
  readonly active: boolean
  toggle(): void
  destroy(): void
}

function pictureInPicture(): DocumentPictureInPicture | undefined {
  return (window as Window & { documentPictureInPicture?: DocumentPictureInPicture })
    .documentPictureInPicture
}

function installFont(doc: Document): void {
  const url = new URL(`${import.meta.env.BASE_URL}${GAME_FONT_FILE}`, window.location.href).href
  const style = doc.createElement('style')
  style.textContent = `@font-face{font-family:"${GAME_FONT}";src:url("${url}") format("truetype");font-display:block}`
  doc.head.appendChild(style)
  void doc.fonts.load(`10px "${GAME_FONT}"`).catch(() => {})
}

/**
 * Moves the game stage (canvas, HUD, labels) into a Document
 * Picture-in-Picture window, then back when that window closes.
 */
export function createFloatingWindow(options: FloatingWindowOptions): FloatingWindowController {
  const api = DEBUG.PIP ? pictureInPicture() : undefined
  let pipWindow: Window | null = null
  let pending = false
  let restoreParent: Node | null = null
  let restoreBefore: Node | null = null
  let removePageHide: (() => void) | null = null

  const restore = (): void => {
    const win = pipWindow
    if (!win) return
    pipWindow = null
    removePageHide?.()
    removePageHide = null
    const stage = options.stage
    const parent =
      restoreParent && restoreParent.isConnected ? restoreParent : options.host
    const before =
      restoreBefore && restoreBefore.parentNode === parent ? restoreBefore : null
    if (stage.ownerDocument !== document || stage.parentElement !== parent) {
      parent.insertBefore(stage, before)
    }
    restoreParent = null
    restoreBefore = null
    options.onLeave?.(win)
  }

  const close = (): void => {
    const win = pipWindow
    restore()
    if (win && !win.closed) win.close()
  }

  const enter = async (): Promise<void> => {
    if (!api || pipWindow || pending) return
    pending = true
    try {
      const win = await api.requestWindow({ width: SCREEN_VIEW_W, height: SCREEN_VIEW_H })
      if (pipWindow) {
        win.close()
        return
      }
      const doc = win.document
      doc.body.style.cssText =
        'margin:0;width:100vw;height:100vh;overflow:hidden;background:#05050a'
      installFont(doc)
      ensureAdvanceArrowStyle(doc)
      restoreParent = options.stage.parentNode
      restoreBefore = options.stage.nextSibling
      doc.body.appendChild(options.stage)
      pipWindow = win
      removePageHide = () => win.removeEventListener('pagehide', onPageHide)
      win.addEventListener('pagehide', onPageHide)
      options.onEnter?.(win)
      win.focus()
    } finally {
      pending = false
    }
  }

  const onPageHide = (): void => {
    restore()
  }

  return {
    get supported() {
      return Boolean(api)
    },
    get active() {
      return pipWindow !== null
    },
    toggle(): void {
      if (pipWindow) {
        close()
        return
      }
      if (!api) return
      void enter().catch((error) => {
        console.warn('Floating window unavailable', error)
      })
    },
    destroy(): void {
      close()
    },
  }
}
