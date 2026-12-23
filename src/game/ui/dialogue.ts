import { GAME_FONT, GAME_FONT_SIZE } from '@/AppConsts'
import { t } from '../../i18n'
import { isDomElement, onGameWindow } from '../windowEvents'
import { createAdvanceArrow } from './arrow'
import { DEFAULT_UI_THEME, dialogSkin, type UiTheme } from './theme'

/** Boîte de dialogue du jeu, en HTML au-dessus du canvas 3D. */
export class Dialogue {
  readonly view: HTMLDivElement
  open = false

  private readonly label: HTMLDivElement
  private readonly arrow: HTMLSpanElement
  private readonly itemImage: HTMLImageElement
  private readonly choices: HTMLDivElement
  private readonly promptInput: HTMLInputElement
  private itemTimer: ReturnType<typeof setTimeout> | undefined
  private resolveAdvance: (() => void) | undefined
  private resolveChoice: ((index: number | null) => void) | undefined
  private choiceCleanup: (() => void) | undefined
  private resolvePrompt: ((value: string | null) => void) | undefined
  private promptCleanup: (() => void) | undefined
  private advanceCleanup: (() => void) | undefined
  private onDismiss: (() => void) | undefined

  constructor(
    host: HTMLElement,
    theme: UiTheme = DEFAULT_UI_THEME,
    private readonly isBlocked?: () => boolean,
  ) {
    this.view = document.createElement('div')
    this.view.id = 'game-dialogue'
    this.view.style.cssText = [
      'position:absolute',
      'left:50%',
      'bottom:16px',
      'transform:translateX(-50%)',
      'width:min(480px,calc(100% - 32px))',
      'min-height:96px',
      'padding:14px 16px',
      'box-sizing:border-box',
      dialogSkin(theme),
      `font-family:"${GAME_FONT}", monospace`,
      `font-size:${GAME_FONT_SIZE}px`,
      'line-height:24px',
      'color:#f4f4ff',
      'white-space:pre-wrap',
      'display:none',
      'z-index:5',
      'pointer-events:auto',
      'cursor:pointer',
    ].join(';')

    this.itemImage = document.createElement('img')
    this.itemImage.style.cssText = [
      'float:left',
      'width:64px',
      'height:64px',
      'margin:0 12px 4px 0',
      'image-rendering:pixelated',
      'display:none',
    ].join(';')

    this.choices = document.createElement('div')
    this.choices.style.cssText = 'display:none;gap:1px;margin-top:3px;pointer-events:auto;max-height:220px;overflow-y:auto;padding-right:4px;line-height:1.2;'

    this.promptInput = document.createElement('input')
    this.promptInput.type = 'text'
    this.promptInput.maxLength = 40
    this.promptInput.autocomplete = 'off'
    this.promptInput.spellcheck = false
    this.promptInput.style.cssText = [
      'display:none',
      'box-sizing:border-box',
      'width:100%',
      'margin-top:10px',
      'padding:6px 8px',
      'background:#080d24',
      'border:2px solid #f5d76e',
      'color:#f4f4ff',
      'font:inherit',
      'outline:none',
      'pointer-events:auto',
    ].join(';')

    this.label = document.createElement('div')
    this.label.setAttribute('aria-live', 'polite')
    this.arrow = createAdvanceArrow()
    this.arrow.style.cssText += ';position:absolute;right:12px;bottom:6px'

    this.view.setAttribute('role', 'dialog')
    this.view.setAttribute('aria-label', t('Dialogue', 'dialogue.aria'))
    // La fermeture est gérée par le pointerdown global de `armAdvance`.
    // Un listener `click` ici pouvait fermer le message suivant : le click
    // émis au relâchement de la souris après avoir fermé le premier message
    // atteignait la nouvelle boîte déjà affichée.
    this.view.append(this.itemImage, this.label, this.promptInput, this.choices, this.arrow)
    host.appendChild(this.view)
  }

  layout(_viewW: number, _viewH: number, _area?: { x: number; y: number; width: number; height: number }): void {
    // Le DOMPositionnement est géré en CSS.
  }

  show(text: string, icon?: string, onDismiss?: () => void): Promise<void> {
    this.settlePrompt(null)
    this.clearAdvance()
    if (this.itemTimer) {
      clearTimeout(this.itemTimer)
      this.itemTimer = undefined
    }
    this.resolveAdvance?.()
    this.onDismiss = onDismiss
    this.label.textContent = text
    this.itemImage.style.display = icon ? 'block' : 'none'
    if (icon) this.itemImage.src = icon
    this.choices.style.display = 'none'
    this.open = true
    this.view.style.display = 'block'
    this.armAdvance()
    return new Promise((resolve) => {
      this.resolveAdvance = resolve
    })
  }

  /**
   * Ferme un message simple au clavier ou par un clic n'importe où.
   * `ask()` retire ce listener avant d'afficher ses propres choix.
   */
  private armAdvance(): void {
    const onKey = (event: KeyboardEvent): void => {
      if (this.isBlocked?.()) return
      if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      this.hide()
    }
    const onPointer = (event: PointerEvent): void => {
      if (this.isBlocked?.()) return
      if (this.resolveChoice || this.resolvePrompt) return
      const target = event.target
      if (isDomElement(target) && target.closest('button, input, textarea, select')) return
      // Fermer le message ne doit pas aussi déclencher le tap dans le jeu
      // (déplacement ou relance de l'interaction).
      event.preventDefault()
      event.stopImmediatePropagation()
      this.hide()
    }
    const removeKey = onGameWindow('keydown', onKey, true)
    const removePointer = onGameWindow('pointerdown', onPointer, true)
    this.advanceCleanup = () => {
      removeKey()
      removePointer()
    }
  }

  private clearAdvance(): void {
    this.advanceCleanup?.()
    this.advanceCleanup = undefined
  }

  /** Affiche un objet reçu et attend que le joueur ferme le message. */
  showItem(name: string, desc: string, icon: string): Promise<void> {
    return this.show(`${name}\n${desc}`, icon)
  }

  /**
   * Sans `choices` : dialogue Oui/Non, renvoie un booléen.
   * Avec `choices` : liste classique à chevrons, renvoie l'index 1..N.
   */
  ask(text: string, choices?: string[]): Promise<boolean | number | null> {
    this.settlePrompt(null)
    this.show(text)
    // Les choix gèrent eux-mêmes clavier et clic.
    this.clearAdvance()
    this.choices.replaceChildren()
    this.choices.style.display = 'flex'
    this.choices.style.flexDirection = 'column'
    const options = choices ?? [t('Yes', 'common.yes'), t('No', 'common.no')]
    let selected = 0
    const buttons: HTMLButtonElement[] = []
    const render = (): void => {
      buttons.forEach((button, index) => {
        button.textContent = `${index === selected ? '▶' : ' '} ${options[index]}`
        button.style.color = index === selected ? '#f5d76e' : '#f4f4ff'
      })
      buttons[selected]?.scrollIntoView({ block: 'nearest' })
    }
    const choose = (index: number): void => {
      if (index < 0 || index >= options.length) return
      const resolve = this.resolveChoice
      this.resolveChoice = undefined
      this.choices.style.display = 'none'
      this.hide()
      resolve?.(index)
    }
    const cancel = (): void => {
      const resolve = this.resolveChoice
      this.resolveChoice = undefined
      this.choices.style.display = 'none'
      this.hide()
      resolve?.(null)
    }
    options.forEach((label, index) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = `  ${label}`
      button.style.cssText = [
        'padding:2px 6px',
        'line-height:1.2',
        'background:transparent',
        'border:0',
        'color:#f4f4ff',
        'font:inherit',
        'text-align:left',
        'cursor:pointer',
      ].join(';')
      button.onclick = (event) => {
        event.stopPropagation()
        choose(index)
      }
      button.onmouseenter = () => {
        selected = index
        render()
      }
      buttons.push(button)
      this.choices.append(button)
    })
    render()
    const onKey = (event: KeyboardEvent): void => {
      if (this.isBlocked?.()) return
      if (event.key === 'ArrowDown' || event.key === 's' || event.key === 'S') {
        event.preventDefault()
        event.stopImmediatePropagation()
        selected = (selected + 1) % options.length
        render()
      } else if (event.key === 'ArrowUp' || event.key === 'w' || event.key === 'W') {
        event.preventDefault()
        event.stopImmediatePropagation()
        selected = (selected - 1 + options.length) % options.length
        render()
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        event.stopImmediatePropagation()
        choose(selected)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        cancel()
      }
    }
    this.choiceCleanup = onGameWindow('keydown', onKey, true)
    return new Promise((resolve) => {
      this.resolveChoice = (index) =>
        resolve(index === null ? null : choices ? index + 1 : index === 0)
    })
  }

  /** Saisie libre ; renvoie la chaîne validée, ou null si le joueur annule. */
  prompt(text: string, icon?: string): Promise<string | null> {
    this.settlePrompt(null)
    if (this.itemTimer) {
      clearTimeout(this.itemTimer)
      this.itemTimer = undefined
    }
    this.resolveAdvance?.()
    this.resolveAdvance = undefined
    this.label.textContent = text
    this.itemImage.style.display = icon ? 'block' : 'none'
    if (icon) this.itemImage.src = icon
    this.choices.style.display = 'none'
    this.promptInput.style.display = 'block'
    this.promptInput.value = ''
    this.arrow.style.display = 'none'
    this.open = true
    this.view.style.display = 'block'
    this.promptInput.focus()
    const onKeyDown = (event: KeyboardEvent): void => {
      if (this.isBlocked?.()) return
      event.stopPropagation()
      if (event.key === 'Enter') {
        event.preventDefault()
        const value = this.promptInput.value.trim()
        if (!value) return
        this.settlePrompt(value)
        this.hide()
      } else if (event.key === 'Escape') {
        event.preventDefault()
        this.settlePrompt(null)
        this.hide()
      }
    }
    this.promptInput.addEventListener('keydown', onKeyDown)
    this.promptCleanup = () => this.promptInput.removeEventListener('keydown', onKeyDown)
    return new Promise((resolve) => {
      this.resolvePrompt = resolve
    })
  }

  private settlePrompt(value: string | null): void {
    const resolve = this.resolvePrompt
    this.resolvePrompt = undefined
    this.promptCleanup?.()
    this.promptCleanup = undefined
    this.promptInput.style.display = 'none'
    this.promptInput.blur()
    this.arrow.style.display = ''
    resolve?.(value)
  }

  hide(): void {
    this.settlePrompt(null)
    this.clearAdvance()
    this.open = false
    const onDismiss = this.onDismiss
    this.onDismiss = undefined
    this.view.style.display = 'none'
    this.choices.style.display = 'none'
    this.choiceCleanup?.()
    this.choiceCleanup = undefined
    this.resolveAdvance?.()
    this.resolveAdvance = undefined
    this.resolveChoice?.(null)
    this.resolveChoice = undefined
    onDismiss?.()
  }

  update(_dt: number): void {}

  destroy(): void {
    if (this.itemTimer) clearTimeout(this.itemTimer)
    this.settlePrompt(null)
    this.view.remove()
  }
}
