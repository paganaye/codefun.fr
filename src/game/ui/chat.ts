import { GAME_FONT, GAME_FONT_SIZE } from '@/AppConsts'
import { t } from '../../i18n'

/** Champ et journal de chat, en DOM au-dessus du canvas du jeu. */
export interface ChatHandlers {
  /** Renvoie true pour garder le chat ouvert après l'envoi. */
  onSend(text: string): boolean
  onClose?(): void
}

const MAX_HISTORY = 80

export class Chat {
  open = false

  private readonly view: HTMLDivElement
  private readonly log: HTMLDivElement
  private readonly input: HTMLInputElement
  private readonly sent: string[] = []
  private sentIndex = 0

  constructor(
    host: HTMLElement,
    private readonly handlers: ChatHandlers,
  ) {
    this.view = document.createElement('div')
    this.view.id = 'game-chat'
    this.view.style.cssText = [
      'position:absolute',
      'left:0',
      'right:0',
      'bottom:16px',
      'z-index:5',
      'display:none',
      'flex-direction:column',
      'align-items:center',
      'gap:6px',
      'pointer-events:none',
      `font:${GAME_FONT_SIZE}px/1.35 "${GAME_FONT}", monospace`,
      'color:#f4f4ff',
    ].join(';')

    this.log = document.createElement('div')
    this.log.style.cssText = [
      'width:min(600px,calc(100% - 32px))',
      'max-height:38vh',
      'overflow-y:auto',
      'padding:8px 10px',
      'box-sizing:border-box',
      'background:rgba(5,5,15,.82)',
      'border:2px solid rgba(232,238,255,.75)',
      'pointer-events:auto',
      'white-space:pre-wrap',
    ].join(';')

    this.input = document.createElement('input')
    this.input.type = 'text'
    this.input.maxLength = 240
    this.input.autocomplete = 'off'
    this.input.spellcheck = false
    this.input.placeholder = t('Message…  (/help for commands)', 'chat.placeholder')
    this.input.style.cssText = [
      'width:min(600px,calc(100% - 32px))',
      'height:38px',
      'padding:0 10px',
      'box-sizing:border-box',
      'background:rgba(5,5,15,.92)',
      'border:2px solid #e8eeff',
      'color:#f4f4ff',
      `font:${GAME_FONT_SIZE}px "${GAME_FONT}", monospace`,
      'outline:none',
      'pointer-events:auto',
    ].join(';')

    this.input.addEventListener('keydown', (event) => {
      // Le jeu ne doit jamais recevoir les touches tapées dans le chat.
      event.stopPropagation()
      if (event.key === 'Enter') {
        event.preventDefault()
        this.submit()
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        this.close()
        return
      }
      if (event.key === 'ArrowUp' && this.sent.length) {
        event.preventDefault()
        this.sentIndex = Math.max(0, this.sentIndex - 1)
        this.input.value = this.sent[this.sentIndex] ?? ''
        this.input.setSelectionRange(this.input.value.length, this.input.value.length)
        return
      }
      if (event.key === 'ArrowDown' && this.sent.length) {
        event.preventDefault()
        this.sentIndex = Math.min(this.sent.length, this.sentIndex + 1)
        this.input.value = this.sent[this.sentIndex] ?? ''
        this.input.setSelectionRange(this.input.value.length, this.input.value.length)
      }
    })

    this.view.append(this.log, this.input)
    host.appendChild(this.view)
    this.updateLogVisibility()
  }

  openWith(prefix = ''): void {
    this.open = true
    this.view.style.display = 'flex'
    this.input.value = prefix
    this.sentIndex = this.sent.length
    requestAnimationFrame(() => {
      this.input.focus()
      this.input.setSelectionRange(this.input.value.length, this.input.value.length)
      this.log.scrollTop = this.log.scrollHeight
    })
  }

  close(): void {
    if (!this.open) return
    this.open = false
    this.view.style.display = 'none'
    this.input.value = ''
    this.input.blur()
    this.handlers.onClose?.()
  }

  addSystem(text: string): void {
    this.addLine(t('System', 'chat.system'), text, '#9fb0e0')
  }

  addMessage(from: string, text: string, kind: 'message' | 'me' | 'private' = 'message'): void {
    if (kind === 'me') this.addLine('', `* ${from} ${text}`, '#f5d76e')
    else if (kind === 'private') this.addLine(`[${t('private', 'chat.private')}] ${from}`, text, '#8fd3ff')
    else this.addLine(from, text, '#f4f4ff')
  }

  clear(): void {
    this.log.replaceChildren()
    this.updateLogVisibility()
    this.sent.length = 0
    this.sentIndex = 0
  }

  destroy(): void {
    this.view.remove()
  }

  private addLine(from: string, text: string, color: string): void {
    const line = document.createElement('div')
    line.style.color = color
    line.textContent = from ? `${from} : ${text}` : text
    this.log.appendChild(line)
    while (this.log.childElementCount > MAX_HISTORY) this.log.firstElementChild?.remove()
    this.updateLogVisibility()
    this.log.scrollTop = this.log.scrollHeight
  }

  /** Le journal vide ne doit pas afficher une seconde barre au-dessus du champ. */
  private updateLogVisibility(): void {
    this.log.style.display = this.log.childElementCount ? 'block' : 'none'
  }

  private submit(): void {
    const text = this.input.value.trim()
    if (!text) {
      this.close()
      return
    }
    if (this.sent[this.sent.length - 1] !== text) this.sent.push(text)
    this.sentIndex = this.sent.length
    const keepOpen = this.handlers.onSend(text)
    this.input.value = ''
    if (!keepOpen) this.close()
  }
}
