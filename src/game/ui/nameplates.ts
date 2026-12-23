import { GAME_FONT, GAME_FONT_SIZE, PIXEL_TEXT_SHADOW } from '@/AppConsts'

export type NameplateMessageKind = 'speech' | 'thought'

interface Nameplate {
  root: HTMLDivElement
  name: HTMLSpanElement
  message: HTMLSpanElement
  tail: HTMLDivElement
  nameText: string
  messageText: string
  messageKind: NameplateMessageKind
  messageUntil: number
}

export interface NameplateActor {
  id: string
  x: number
  y: number
  /** Hauteur jeu du sommet de la tête. */
  z: number
  /** Hauteur jeu des pieds, pour ancrer le message d'action au sol. */
  footZ?: number
}

type GameMessageKind = NameplateMessageKind | 'notice'

interface GameMessage {
  root: HTMLDivElement
  text: HTMLSpanElement
  tail: HTMLDivElement
  kind: GameMessageKind
  until: number
  x: number
  y: number
  z: number
}

/** Durée d'affichage estimée à 120 mots/minute, bornée comme dans le jeu. */
function readingTimeMs(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length
  return Math.max(3000, Math.min(15000, 1200 + (words / 120) * 60_000))
}

/**
 * Pseudos et bulles en HTML au-dessus du canvas 3D.
 * Une seule boîte par personnage : `Nom` ou `Nom: message`.
 * Un seul pseudo est affiché à la fois : l'acteur ciblé par le jeu. Les bulles
 * de dialogue restent visibles même pour les autres personnages.
 */
export class Nameplates {
  readonly view: HTMLDivElement
  private readonly labels = new Map<string, Nameplate>()
  private readonly gameMessages = new Map<string, GameMessage>()
  private readonly noticeRoot: HTMLDivElement
  private noticeText = ''
  private noticeUntil = 0

  constructor(host: HTMLElement) {
    this.view = document.createElement('div')
    this.view.id = 'game-game-label-layer'
    this.view.style.cssText = [
      'position:absolute',
      'inset:0',
      'overflow:hidden',
      'pointer-events:none',
      'z-index:3',
    ].join(';')
    host.appendChild(this.view)

    this.noticeRoot = document.createElement('div')
    this.noticeRoot.style.cssText = [
      'position:absolute',
      'left:0',
      'top:0',
      'max-width:200px',
      'padding:4px 7px',
      'box-sizing:border-box',
      'background:#101a44',
      'border:2px solid #e8eeff',
      'border-radius:0',
      'box-shadow:3px 3px 0 rgba(5,5,10,.5)',
      'color:#f4f4ff',
      `font-family:"${GAME_FONT}", monospace`,
      `font-size:${GAME_FONT_SIZE}px`,
      'line-height:1.35',
      'text-align:center',
      'white-space:normal',
      'overflow-wrap:anywhere',
      'display:none',
      'pointer-events:auto',
      'user-select:text',
    ].join(';')
    this.view.appendChild(this.noticeRoot)
  }

  /** Affiche un message temporaire ancré sur un point du jeu. */
  setGameMessage(
    id: string,
    x: number,
    y: number,
    z: number,
    text: string | null,
    kind: GameMessageKind = 'speech',
    durationMs?: number,
  ): void {
    const trimmed = text?.trim() ?? ''
    if (!trimmed) {
      this.removeGameMessage(id)
      return
    }
    let message = this.gameMessages.get(id)
    if (!message) {
      const root = document.createElement('div')
      const label = document.createElement('span')
      const tail = document.createElement('div')
      root.append(label, tail)
      this.view.appendChild(root)
      message = { root, text: label, tail, kind, until: 0, x, y, z }
      this.gameMessages.set(id, message)
    }
    message.x = x
    message.y = y
    message.z = z
    message.text.textContent = trimmed
    message.until = performance.now() + (
      durationMs !== undefined ? Math.max(500, durationMs) : readingTimeMs(trimmed)
    )
    this.styleGameMessage(message, kind)
  }

  /** Affiche un message d'action carré sous le joueur local. */
  setNotice(text: string | null, durationMs = 2000): void {
    this.noticeText = text?.trim() ?? ''
    const duration = Number.isFinite(durationMs) ? Math.max(500, durationMs) : 2000
    this.noticeUntil = this.noticeText ? performance.now() + duration : 0
    this.renderNotice()
  }

  setName(id: string, name: string): void {
    const label = this.ensure(id)
    label.nameText = name.trim()
    this.render(label)
  }

  setMessage(
    id: string,
    text: string | null,
    kind: NameplateMessageKind = 'speech',
    durationMs?: number,
  ): void {
    const label = this.ensure(id)
    label.messageText = text?.trim() ?? ''
    label.messageKind = kind
    label.messageUntil = label.messageText
      ? performance.now() + (durationMs !== undefined ? Math.max(500, durationMs) : readingTimeMs(label.messageText))
      : 0
    this.render(label)
  }

  remove(id: string): void {
    this.labels.get(id)?.root.remove()
    this.labels.delete(id)
    if (id === 'local') this.clearNotice()
  }

  removeGameMessage(id: string): void {
    this.gameMessages.get(id)?.root.remove()
    this.gameMessages.delete(id)
  }

  update(
    project: (x: number, y: number, z: number) => { x: number; y: number; visible: boolean },
    hostWidth: number,
    hostHeight: number,
    actors: NameplateActor[],
    focusedId = 'local',
  ): void {
    const now = performance.now()
    if (this.noticeText && now > this.noticeUntil) this.clearNotice()
    for (const [id, message] of this.gameMessages) {
      if (now > message.until) {
        this.removeGameMessage(id)
        continue
      }
      const point = project(message.x, message.y, message.z)
      if (!point.visible) {
        message.root.style.display = 'none'
        continue
      }
      const left = Math.round((point.x * 0.5 + 0.5) * hostWidth)
      const top = Math.round((-point.y * 0.5 + 0.5) * hostHeight)
      const anchor = message.kind === 'notice' ? 'translate(-50%, 8px)' : 'translate(-50%, -100%)'
      message.root.style.display = 'block'
      message.root.style.transform = `translate(${left}px, ${top}px) ${anchor}`
    }
    const localActor = actors.find((actor) => actor.id === 'local')
    if (this.noticeText && localActor) {
      const point = project(localActor.x, localActor.y, localActor.footZ ?? 0)
      if (!point.visible) {
        this.noticeRoot.style.display = 'none'
      } else {
        const left = Math.round((point.x * 0.5 + 0.5) * hostWidth)
        const top = Math.round((-point.y * 0.5 + 0.5) * hostHeight)
        this.noticeRoot.style.display = 'block'
        this.noticeRoot.style.transform = `translate(${left}px, ${top}px) translate(-50%, 8px)`
      }
    } else {
      this.noticeRoot.style.display = 'none'
    }
    for (const actor of actors) {
      const label = this.labels.get(actor.id)
      if (!label) continue
      if (label.messageText && now > label.messageUntil) {
        label.messageText = ''
        label.messageUntil = 0
        this.render(label)
      }
      const point = project(actor.x, actor.y, actor.z)
      if (!point.visible) {
        label.root.style.display = 'none'
        continue
      }
      const visible = !!label.messageText || (actor.id === focusedId && !!label.nameText)
      label.root.style.display = visible ? 'block' : 'none'
      if (!visible) continue
      const left = Math.round((point.x * 0.5 + 0.5) * hostWidth)
      const top = Math.round((-point.y * 0.5 + 0.5) * hostHeight)
      // The thought tail extends further down, so lift the whole bubble to
      // keep it visually attached to the thinker's head.
      const lift = label.messageText && label.messageKind === 'thought' ? 10 : 0
      label.root.style.transform = `translate(${left}px, ${top - lift}px) translate(-50%, -100%)`
    }
  }

  destroy(): void {
    this.view.remove()
    this.labels.clear()
    this.gameMessages.clear()
    this.clearNotice()
  }

  private styleGameMessage(message: GameMessage, kind: GameMessageKind): void {
    const root = message.root
    message.kind = kind
    root.style.cssText = [
      'position:absolute',
      'left:0',
      'top:0',
      'max-width:170px',
      'box-sizing:border-box',
      `font-family:"${GAME_FONT}", monospace`,
      `font-size:${GAME_FONT_SIZE}px`,
      'white-space:normal',
      'overflow-wrap:anywhere',
      'text-align:center',
      'transform-origin:50% 100%',
      'display:block',
      'pointer-events:auto',
      'user-select:text',
    ].join(';')
    message.tail.replaceChildren()
    message.tail.style.cssText = 'position:absolute;display:block;pointer-events:none;'
    if (kind === 'notice') {
      root.style.padding = '4px 7px'
      root.style.background = '#101a44'
      root.style.border = '2px solid #e8eeff'
      root.style.borderRadius = '0'
      root.style.boxShadow = '3px 3px 0 rgba(5,5,10,.5)'
      root.style.color = '#f4f4ff'
      root.style.lineHeight = '1.35'
      message.text.style.color = '#f4f4ff'
      message.tail.style.display = 'none'
    } else if (kind === 'thought') {
      root.style.padding = '4px 7px 5px'
      root.style.background = '#eef4ff'
      root.style.border = '2px solid #52618f'
      root.style.borderRadius = '10px'
      root.style.boxShadow = '2px 2px 0 rgba(5,5,10,.4)'
      root.style.color = '#202846'
      root.style.lineHeight = '10px'
      message.text.style.color = '#202846'
      this.renderGameThoughtTail(message.tail)
    } else {
      root.style.padding = '4px 7px 5px'
      root.style.background = '#f6f1dc'
      root.style.border = '2px solid #1b1830'
      root.style.borderRadius = '10px'
      root.style.boxShadow = '2px 2px 0 rgba(5,5,10,.45)'
      root.style.color = '#1b1830'
      root.style.lineHeight = '10px'
      message.text.style.color = '#1b1830'
      this.renderGameSpeechTail(message.tail)
    }
  }

  private renderGameSpeechTail(tail: HTMLDivElement): void {
    tail.style.left = '50%'
    tail.style.bottom = '-9px'
    tail.style.transform = 'translateX(-50%)'
    tail.style.width = '14px'
    tail.style.height = '9px'
    const outer = document.createElement('span')
    outer.style.cssText = [
      'position:absolute',
      'left:4px',
      'top:0',
      'width:0',
      'height:0',
      'border-left:7px solid transparent',
      'border-right:7px solid transparent',
      'border-top:9px solid #1b1830',
    ].join(';')
    const inner = document.createElement('span')
    inner.style.cssText = [
      'position:absolute',
      'left:6px',
      'top:0',
      'width:0',
      'height:0',
      'border-left:5px solid transparent',
      'border-right:5px solid transparent',
      'border-top:7px solid #f6f1dc',
    ].join(';')
    tail.append(outer, inner)
  }

  private renderGameThoughtTail(tail: HTMLDivElement): void {
    tail.style.left = '50%'
    tail.style.bottom = '-19px'
    tail.style.transform = 'translateX(-50%)'
    tail.style.width = '12px'
    tail.style.height = '19px'
    for (const dot of [
      { size: 7, left: 20, bottom: 12 },
      { size: 5, left: 18, bottom: 6 },
      { size: 4, left: 12, bottom: 1 },
    ]) {
      const circle = document.createElement('span')
      circle.style.cssText = [
        'position:absolute',
        `left:${dot.left}px`,
        `bottom:${dot.bottom}px`,
        `width:${dot.size}px`,
        `height:${dot.size}px`,
        'box-sizing:border-box',
        'border:1px solid #52618f',
        'border-radius:50%',
        'background:#eef4ff',
      ].join(';')
      tail.append(circle)
    }
  }

  private clearNotice(): void {
    this.noticeText = ''
    this.noticeUntil = 0
    this.renderNotice()
  }

  private renderNotice(): void {
    this.noticeRoot.textContent = this.noticeText
    this.noticeRoot.style.display = this.noticeText ? 'block' : 'none'
  }

  private ensure(id: string): Nameplate {
    const existing = this.labels.get(id)
    if (existing) return existing

    const root = document.createElement('div')
    root.style.cssText = [
      'position:absolute',
      'left:0',
      'top:0',
      'max-width:170px',
      'padding:2px 4px',
      'box-sizing:border-box',
      'background:transparent',
      'border:0',
      'color:#f5f7ff',
      `font-family:"${GAME_FONT}", monospace`,
      `font-size:${GAME_FONT_SIZE}px`,
      'line-height:10px',
      'white-space:normal',
      'overflow-wrap:anywhere',
      'text-shadow:' + PIXEL_TEXT_SHADOW,
      'transform-origin:50% 100%',
      'display:none',
      'pointer-events:auto',
      'user-select:text',
    ].join(';')

    const name = document.createElement('span')
    name.style.color = '#ffe7a3'
    const message = document.createElement('span')
    message.style.color = '#f5f7ff'

    const tail = document.createElement('div')
    tail.style.display = 'none'

    root.append(name, message, tail)
    this.view.appendChild(root)
    const label: Nameplate = {
      root,
      name,
      message,
      tail,
      nameText: '',
      messageText: '',
      messageKind: 'speech',
      messageUntil: 0,
    }
    this.labels.set(id, label)
    return label
  }

  private render(label: Nameplate): void {
    if (label.messageText) {
      label.name.textContent = label.nameText
      label.name.style.display = 'block'
      label.name.style.fontSize = '0.85em'
      label.name.style.lineHeight = '10px'
      label.name.style.marginBottom = '1px'
      label.message.textContent = label.messageText
      label.message.style.display = 'block'
      label.root.style.padding = '4px 7px 5px'
      label.root.style.textShadow = 'none'
      if (label.messageKind === 'thought') {
        label.root.style.background = '#eef4ff'
        label.root.style.border = '2px solid #52618f'
        label.root.style.borderRadius = '10px'
        label.root.style.boxShadow = '2px 2px 0 rgba(5,5,10,.4)'
        label.name.style.color = '#52618f'
        label.message.style.color = '#202846'
      } else {
        label.root.style.background = '#f6f1dc'
        label.root.style.border = '2px solid #1b1830'
        label.root.style.borderRadius = '10px'
        label.root.style.boxShadow = '2px 2px 0 rgba(5,5,10,.45)'
        label.name.style.color = '#8a3f22'
        label.message.style.color = '#1b1830'
      }
      this.renderTail(label)
    } else {
      label.name.textContent = label.nameText
      label.name.style.display = 'inline'
      label.name.style.fontSize = ''
      label.name.style.lineHeight = ''
      label.name.style.marginBottom = ''
      label.name.style.color = '#ffe7a3'
      label.message.textContent = ''
      label.message.style.display = 'none'
      label.root.style.padding = '2px 4px'
      label.root.style.background = 'transparent'
      label.root.style.border = "1px solid #00000001" // hack to avoid artifacts
      label.root.style.boxShadow = 'none'
      label.root.style.textShadow = PIXEL_TEXT_SHADOW
      label.tail.style.display = 'none'
    }
    label.root.style.display = label.nameText || label.messageText ? 'block' : 'none'
  }

  private renderTail(label: Nameplate): void {
    label.tail.replaceChildren()
    label.tail.style.cssText = 'position:absolute;display:block;pointer-events:none;'
    if (label.messageKind === 'thought') {
      label.tail.style.left = '50%'
      label.tail.style.bottom = '-19px'
      label.tail.style.transform = 'translateX(-50%)'
      label.tail.style.width = '12px'
      label.tail.style.height = '19px'
      const dots = [
        { size: 7, left: 20, bottom: 12 },
        { size: 5, left: 18, bottom: 6 },
        { size: 4, left: 12, bottom: 1 },
      ]
      for (const dot of dots) {
        const circle = document.createElement('span')
        circle.style.cssText = [
          'position:absolute',
          `left:${dot.left}px`,
          `bottom:${dot.bottom}px`,
          `width:${dot.size}px`,
          `height:${dot.size}px`,
          'box-sizing:border-box',
          'border:1px solid #52618f',
          'border-radius:50%',
          'background:#eef4ff',
        ].join(';')
        label.tail.append(circle)
      }
      return
    }
    label.tail.style.left = '50%'
    label.tail.style.bottom = '-9px'
    label.tail.style.transform = 'translateX(-50%)'
    label.tail.style.width = '14px'
    label.tail.style.height = '9px'
    const outer = document.createElement('span')
    outer.style.cssText = [
      'position:absolute',
      'left:4px',
      'top:0',
      'width:0',
      'height:0',
      'border-left:7px solid transparent',
      'border-right:7px solid transparent',
      'border-top:9px solid #1b1830',
    ].join(';')
    const inner = document.createElement('span')
    inner.style.cssText = [
      'position:absolute',
      'left:6px',
      'top:0',
      'width:0',
      'height:0',
      'border-left:5px solid transparent',
      'border-right:5px solid transparent',
      'border-top:7px solid #f6f1dc',
    ].join(';')
    label.tail.append(outer, inner)
  }
}
