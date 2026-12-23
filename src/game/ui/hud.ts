import { GAME_FONT, GAME_FONT_SIZE, PIXEL_TEXT_SHADOW } from '@/AppConsts'
import { t } from '../../i18n'
import type { ScreenRect } from '../focusArea'
import { DEFAULT_UI_THEME, windowSkin, type UiTheme } from './theme'

/** Éléments d'interface non scriptables : bandeau de carte, prompt et erreurs. */
export class Hud {
  readonly view: HTMLDivElement
  private readonly banner: HTMLDivElement
  private readonly prompt: HTMLDivElement
  private readonly scriptError: HTMLDivElement
  private floatingButton: HTMLButtonElement | undefined
  private uiOpen = false
  private time = 0
  private bannerSticky = false
  private scriptErrorTimer: ReturnType<typeof setTimeout> | undefined

  constructor(
    host: HTMLElement,
    name: string,
    _icons?: Record<string, string>,
    _config?: unknown,
    theme: UiTheme = DEFAULT_UI_THEME,
  ) {
    const skin = windowSkin(theme)
    this.view = document.createElement('div')
    this.view.id = 'game-hud'
    this.view.style.cssText = [
      'position:absolute',
      'inset:0',
      'pointer-events:none',
      'z-index:4',
      `font-family:"${GAME_FONT}", monospace`,
      `font-size:${GAME_FONT_SIZE}px`,
      'color:#f4f7ff',
      'text-shadow:' + PIXEL_TEXT_SHADOW,
    ].join(';')

    this.banner = document.createElement('div')
    this.banner.id = 'game-map-title'
    this.banner.textContent = name
    this.banner.style.cssText = [
      'position:absolute',
      'top:8px',
      'left:50%',
      'z-index:2',
      'transform:translateX(-50%)',
      'padding:4px 10px',
      'white-space:nowrap',
      'pointer-events:auto',
      'user-select:text',
      skin,
    ].join(';')

    this.prompt = document.createElement('div')
    this.prompt.id = 'game-prompt'
    this.prompt.style.cssText = [
      'position:absolute',
      'left:50%',
      'bottom:58px',
      'transform:translateX(-50%)',
      'padding:3px 8px',
      'color:#ffe7a3',
      'white-space:nowrap',
      'display:none',
      'pointer-events:auto',
      'user-select:text',
      skin,
    ].join(';')

    this.scriptError = document.createElement('div')
    this.scriptError.id = 'game-script-error'
    this.scriptError.style.cssText = [
      'position:absolute',
      'left:16px',
      'top:76px',
      'max-width:min(640px, calc(100% - 32px))',
      'box-sizing:border-box',
      'padding:8px 10px',
      'background:linear-gradient(180deg, rgba(92,28,52,.97), rgba(45,10,28,.98))',
      'border:1px solid #ffb3b3',
      'border-radius:3px',
      'box-shadow:inset 0 0 0 1px #ff6f7f, 2px 2px 0 rgba(0,0,0,.55)',
      'color:#ffd0d0',
      'white-space:pre-wrap',
      'display:none',
      'pointer-events:auto',
      'cursor:pointer',
    ].join(';')
    this.scriptError.title = t('Click to close', 'hud.script_error.close')
    this.scriptError.addEventListener('click', () => this.clearScriptError())

    this.view.append(this.banner, this.prompt, this.scriptError)
    host.appendChild(this.view)
  }

  layout(_viewW: number, _viewH: number): void {
    // Le bandeau et le prompt sont positionnés en CSS.
  }

  /** Rectangles occupés par les éléments fixes du HUD. */
  getReservedRects(): ScreenRect[] {
    if (this.banner.style.display === 'none') return []
    const width = this.banner.offsetWidth
    const height = this.banner.offsetHeight
    if (width <= 0 || height <= 0) return []
    return [{
      x: this.banner.offsetLeft - width / 2,
      y: this.banner.offsetTop,
      width,
      height,
    }]
  }

  setUiOpen(open: boolean): void {
    this.uiOpen = open
    if (open) this.prompt.style.display = 'none'
  }

  /** Message contextuel affiché près du joueur, ex. « Espace pour parler ». */
  setPrompt(text: string | null): void {
    this.prompt.textContent = text ?? ''
    this.prompt.style.display = text && !this.uiOpen ? 'block' : 'none'
  }

  /** Affiche une erreur de script pendant 30 s, ou jusqu'au clic. */
  showScriptError(text: string): void {
    if (this.scriptErrorTimer) clearTimeout(this.scriptErrorTimer)
    this.scriptError.textContent = text
    this.scriptError.style.display = 'block'
    this.scriptErrorTimer = setTimeout(() => this.clearScriptError(), 30_000)
  }

  clearScriptError(): void {
    if (this.scriptErrorTimer) {
      clearTimeout(this.scriptErrorTimer)
      this.scriptErrorTimer = undefined
    }
    this.scriptError.style.display = 'none'
  }

  /** Adds the button that moves the game stage into a floating window. */
  setFloatingToggle(handler: () => void): void {
    if (this.floatingButton) return
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = 'PiP'
    button.title = t('Floating window', 'hud.floating_window')
    button.setAttribute('aria-label', button.title)
    button.style.cssText = [
      'position:absolute',
      'top:8px',
      'right:8px',
      'z-index:3',
      'padding:3px 6px',
      'border:1px solid #314071',
      'border-radius:3px',
      'background:rgba(11,16,48,.72)',
      'color:#e8eeff',
      'font:inherit',
      'line-height:1',
      'cursor:pointer',
      'pointer-events:auto',
    ].join(';')
    button.addEventListener('click', handler)
    this.view.appendChild(button)
    this.floatingButton = button
  }

  setFloatingActive(active: boolean): void {
    if (!this.floatingButton) return
    const title = active
      ? t('Close floating window', 'hud.floating_window.close')
      : t('Floating window', 'hud.floating_window')
    this.floatingButton.title = title
    this.floatingButton.setAttribute('aria-label', title)
  }

  /** Réaffiche le bandeau de titre, par exemple après un changement de carte. */
  showBanner(name: string): void {
    this.bannerSticky = false
    this.banner.textContent = name
    this.banner.style.display = 'block'
    this.banner.style.opacity = '1'
    this.time = 0
  }

  /** Affiche un titre persistant piloté par un script. Chaîne vide = masquer. */
  setTitle(text: string): void {
    if (!text) {
      this.banner.style.display = 'none'
      this.bannerSticky = false
      return
    }
    this.bannerSticky = true
    this.banner.textContent = text
    this.banner.style.display = 'block'
    this.banner.style.opacity = '1'
  }

  update(dt: number): void {
    if (!this.banner.isConnected || this.banner.style.display === 'none') return
    if (this.bannerSticky) return
    this.time += dt
    if (this.time < 3) return
    this.banner.style.opacity = String(Math.max(0, 1 - (this.time - 3) / 0.8))
    if (this.time >= 3.8) this.banner.style.display = 'none'
  }

  destroy(): void {
    this.view.remove()
  }
}
