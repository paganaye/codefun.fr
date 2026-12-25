import { GAME_FONT, GAME_FONT_SIZE, PIXEL_TEXT_SHADOW, VIEW_W, VIEW_H } from '@/AppConsts'
import { parseIconRef } from '../iconRef'
import type { ScreenRect } from '../focusArea'
import { buttonSkin, DEFAULT_UI_THEME, windowSkin, type UiTheme } from './theme'

type ScriptHudAlign =
  | 'top-left' | 'top' | 'top-right'
  | 'left' | 'center' | 'right'
  | 'bottom-left' | 'bottom' | 'bottom-right'

type ScriptHudDirection = 'row' | 'column'
type ScriptHudAlignItems = 'start' | 'center' | 'end' | 'stretch'

export interface ScriptHudOptions {
  align?: ScriptHudAlign
  width?: number
  margin?: number
  gap?: number
  title?: string | null
  direction?: ScriptHudDirection
  alignItems?: ScriptHudAlignItems
}

export interface ScriptHudGroupOptions {
  direction?: ScriptHudDirection
  gap?: number
  grow?: boolean
  alignItems?: ScriptHudAlignItems
  width?: number
}

export interface ScriptHudTextOptions {
  color?: string
  size?: number
  icon?: string
}

export interface ScriptHudImageOptions {
  width?: number
  height?: number
}

export interface ScriptHudIconOptions {
  size?: number
}

export interface ScriptHudButtonOptions {
  event?: string
}

export interface ScriptHudBarOptions {
  height?: number
  color?: string
  icon?: string
}

const DEFAULT_WIDTH = 160
const DEFAULT_GAP = 3

function asString(value: unknown): string {
  if (value && typeof value === 'object' && 'id' in value) {
    return String((value as { id: unknown }).id)
  }
  return value === undefined || value === null ? '' : String(value)
}

function asNumber(value: unknown, fallback: number): number {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function asOptions(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function alignValue(value: unknown): string {
  if (value === 'start') return 'flex-start'
  if (value === 'end') return 'flex-end'
  if (value === 'center') return 'center'
  return 'stretch'
}

function resolveIcon(icons: Record<string, string>, name: string): string | undefined {
  return icons[name] ?? icons[parseIconRef(name).id]
}

function createIconImage(
  icons: Record<string, string>,
  name: string,
  size: number,
): HTMLImageElement {
  const image = document.createElement('img')
  image.alt = ''
  image.style.cssText = `width:${size}px;height:${size}px;flex:0 0 ${size}px;image-rendering:pixelated;display:block;`
  const src = resolveIcon(icons, name)
  if (src) image.src = src
  else image.style.display = 'none'
  return image
}

/** Groupe de contenu HUD : colonne, ligne ou sous-groupe. */
export class ScriptHudGroup {
  readonly __codefunHandle = true as const
  private removed = false

  constructor(
    readonly view: HTMLElement,
    private readonly icons: Record<string, string>,
    private readonly emitEvent: (event: string) => void,
    private readonly elements: Set<ScriptHudElement>,
    private readonly theme: UiTheme = DEFAULT_UI_THEME,
    private readonly onLayoutChange?: () => void,
  ) {}

  text(value: unknown, rawOptions?: unknown): ScriptHudText {
    this.assertOpen()
    const options = asOptions(rawOptions)
    const row = document.createElement('div')
    row.style.cssText = 'display:flex;align-items:center;gap:4px;min-width:0;'
    if (typeof options.icon === 'string' && options.icon) {
      row.append(createIconImage(this.icons, options.icon, 12))
    }
    const label = document.createElement('span')
    label.textContent = asString(value)
    label.style.cssText = [
      'white-space:pre-wrap',
      'line-height:1.25',
      'min-width:0',
      `color:${typeof options.color === 'string' ? options.color : '#e8eeff'}`,
      `font-size:${asNumber(options.size, GAME_FONT_SIZE)}px`,
    ].join(';')
    row.append(label)
    this.view.append(row)
    this.onLayoutChange?.()
    const element = new ScriptHudText(row, label, () => this.elements.delete(element))
    this.elements.add(element)
    return element
  }

  image(src: unknown, rawOptions?: unknown): ScriptHudImage {
    this.assertOpen()
    const options = asOptions(rawOptions)
    const width = Math.max(1, asNumber(options.width, 32))
    const height = Math.max(1, asNumber(options.height, width))
    const node = document.createElement('img')
    node.src = asString(src)
    node.alt = ''
    node.style.cssText = [
      `width:${width}px`,
      `height:${height}px`,
      'object-fit:contain',
      'image-rendering:pixelated',
      'display:block',
    ].join(';')
    const event = typeof options.event === 'string' && options.event ? options.event : ''
    const label = typeof options.label === 'string' && options.label ? options.label : event
    if (event) {
      node.style.cursor = 'pointer'
      node.setAttribute('role', 'button')
      node.setAttribute('aria-label', label)
      node.tabIndex = 0
      const activate = (): void => this.emitEvent(event)
      node.addEventListener('click', activate)
      node.addEventListener('keydown', (keyEvent) => {
        if (keyEvent.key !== 'Enter' && keyEvent.key !== ' ') return
        keyEvent.preventDefault()
        activate()
      })
    }
    this.view.append(node)
    this.onLayoutChange?.()
    const element = new ScriptHudImage(node, () => this.elements.delete(element))
    this.elements.add(element)
    return element
  }

  icon(name: unknown, rawOptions?: unknown): ScriptHudIcon {
    this.assertOpen()
    const options = asOptions(rawOptions)
    const size = Math.max(1, asNumber(options.size, 12))
    const node = createIconImage(this.icons, asString(name), size)
    this.view.append(node)
    this.onLayoutChange?.()
    const element = new ScriptHudIcon(
      node,
      (next) => resolveIcon(this.icons, next),
      () => this.elements.delete(element),
    )
    this.elements.add(element)
    return element
  }

  bar(value: unknown, max: unknown, rawOptions?: unknown): ScriptHudBar {
    this.assertOpen()
    const options = asOptions(rawOptions)
    const height = Math.max(2, asNumber(options.height, 6))
    const row = document.createElement('div')
    row.style.cssText = 'display:flex;align-items:center;gap:4px;min-width:0;'
    if (typeof options.icon === 'string' && options.icon) {
      row.append(createIconImage(this.icons, options.icon, 12))
    }
    const track = document.createElement('div')
    track.style.cssText = [
      'position:relative',
      'flex:1 1 auto',
      'min-width:0',
      `height:${height}px`,
      'background:#070b18',
      'border:1px solid #02030a',
      'border-radius:1px',
      'box-shadow:inset 0 1px 0 rgba(255,255,255,.12), inset 0 0 0 1px rgba(45,63,126,.55)',
      'box-sizing:border-box',
      'overflow:hidden',
    ].join(';')
    const fill = document.createElement('div')
    fill.style.cssText = [
      'position:absolute',
      'inset:0 auto 0 0',
      'width:0%',
      'border-radius:1px',
      `background:${typeof options.color === 'string' ? options.color : '#4f78e8'}`,
      'box-shadow:inset 0 1px 0 rgba(255,255,255,.45), inset 0 -1px 0 rgba(0,0,0,.55)',
    ].join(';')
    track.append(fill)
    row.append(track)
    this.view.append(row)
    this.onLayoutChange?.()
    const element = new ScriptHudBar(
      row,
      fill,
      Math.max(1, asNumber(max, 1)),
      () => this.elements.delete(element),
    )
    element.set(value, max)
    this.elements.add(element)
    return element
  }

  button(label: unknown, rawOptions?: unknown): ScriptHudButton {
    this.assertOpen()
    const options = asOptions(rawOptions)
    const event = typeof options.event === 'string' && options.event
      ? options.event
      : `hud:${this.elements.size + 1}`
    const node = document.createElement('button')
    node.type = 'button'
    node.textContent = asString(label)
    node.style.cssText = [
      'align-self:flex-start',
      'padding:4px 10px',
      buttonSkin(this.theme),
      `color:${this.theme.text}`,
      'font:inherit',
      'cursor:pointer',
    ].join(';')
    node.addEventListener('click', () => this.emitEvent(event))
    this.view.append(node)
    this.onLayoutChange?.()
    const element = new ScriptHudButton(node, () => this.elements.delete(element))
    this.elements.add(element)
    return element
  }

  row(rawOptions?: unknown): ScriptHudGroup {
    this.assertOpen()
    const options = asOptions(rawOptions)
    const direction: ScriptHudDirection = options.direction === 'row' ? 'row' : 'column'
    const gap = Math.max(0, asNumber(options.gap, DEFAULT_GAP))
    const node = document.createElement('div')
    node.style.cssText = [
      'display:flex',
      `flex-direction:${direction}`,
      `gap:${gap}px`,
      `align-items:${alignValue(options.alignItems)}`,
      'min-width:0',
    ].join(';')
    if (options.grow === true) node.style.flex = '1 1 auto'
    if (options.width !== undefined) {
      node.style.width = `${Math.max(1, asNumber(options.width, 1))}px`
      node.style.flex = '0 0 auto'
    }
    this.view.append(node)
    this.onLayoutChange?.()
    return new ScriptHudGroup(node, this.icons, this.emitEvent, this.elements, this.theme, this.onLayoutChange)
  }

  remove(): void {
    if (this.removed) return
    this.removed = true
    this.view.remove()
    this.onLayoutChange?.()
  }

  private assertOpen(): void {
    if (this.removed) throw new Error('HUD removed.')
  }
}

/** Runtime HUD created from a Codefun script. It is intentionally not persisted. */
export class ScriptHud {
  readonly __codefunHandle = true as const
  readonly view: HTMLDivElement
  private readonly group: ScriptHudGroup
  private readonly elements = new Set<ScriptHudElement>()
  private readonly onRemove: () => void
  private readonly onLayoutChange?: () => void
  private readonly align: ScriptHudAlign
  private removed = false

  constructor(
    host: HTMLElement,
    options: ScriptHudOptions,
    icons: Record<string, string>,
    emitEvent: (event: string) => void,
    onRemove: () => void,
    theme: UiTheme = DEFAULT_UI_THEME,
    onLayoutChange?: () => void,
  ) {
    this.onRemove = onRemove
    this.onLayoutChange = onLayoutChange
    const align: ScriptHudAlign = options.align ?? 'top-left'
    this.align = align
    const margin = Math.max(0, asNumber(options.margin, 6))
    const width = Math.max(1, Math.min(asNumber(options.width, DEFAULT_WIDTH), VIEW_W - margin * 2))
    const gap = Math.max(0, asNumber(options.gap, DEFAULT_GAP))
    const vertical = align.startsWith('top') ? 'top' : align.startsWith('bottom') ? 'bottom' : 'center'
    const horizontal = align.endsWith('left') ? 'left' : align.endsWith('right') ? 'right' : 'center'
    const direction: ScriptHudDirection = options.direction === 'row' ? 'row' : 'column'

    this.view = document.createElement('div')
    this.view.id = 'game-script-hud'
    this.view.style.cssText = [
      'position:absolute',
      `width:${width}px`,
      `max-height:${Math.max(1, VIEW_H - margin * 2)}px`,
      'box-sizing:border-box',
      'display:flex',
      `flex-direction:${direction}`,
      `align-items:${alignValue(options.alignItems)}`,
      `gap:${gap}px`,
      'padding:4px',
      'z-index:4',
      'pointer-events:auto',
      'user-select:text',
      `font-family:"${GAME_FONT}", monospace`,
      `font-size:${GAME_FONT_SIZE}px`,
      'color:#f4f7ff',
      'text-shadow:' + PIXEL_TEXT_SHADOW,
      windowSkin(theme),
    ].join(';')

    if (vertical === 'top') this.view.style.top = `${margin}px`
    else if (vertical === 'bottom') this.view.style.bottom = `${margin}px`
    else this.view.style.top = '50%'

    if (horizontal === 'left') this.view.style.left = `${margin}px`
    else if (horizontal === 'right') this.view.style.right = `${margin}px`
    else this.view.style.left = '50%'

    const transforms: string[] = []
    if (vertical === 'center') transforms.push('translateY(-50%)')
    if (horizontal === 'center') transforms.push('translateX(-50%)')
    if (transforms.length) this.view.style.transform = transforms.join(' ')

    if (options.title !== undefined && options.title !== null && options.title !== '') {
      const title = document.createElement('div')
      title.textContent = options.title
      title.style.cssText = [
        'padding-bottom:2px',
        'border-bottom:1px solid rgba(126,155,255,.55)',
        'color:#ffe7a3',
        'font-weight:normal',
      ].join(';')
      this.view.append(title)
    }

    this.group = new ScriptHudGroup(this.view, icons, emitEvent, this.elements, theme, onLayoutChange)
    host.appendChild(this.view)
    onLayoutChange?.()
  }

  text(value: unknown, rawOptions?: unknown): ScriptHudText {
    this.assertOpen()
    return this.group.text(value, rawOptions)
  }

  image(src: unknown, rawOptions?: unknown): ScriptHudImage {
    this.assertOpen()
    return this.group.image(src, rawOptions)
  }

  icon(name: unknown, rawOptions?: unknown): ScriptHudIcon {
    this.assertOpen()
    return this.group.icon(name, rawOptions)
  }

  bar(value: unknown, max: unknown, rawOptions?: unknown): ScriptHudBar {
    this.assertOpen()
    return this.group.bar(value, max, rawOptions)
  }

  button(label: unknown, rawOptions?: unknown): ScriptHudButton {
    this.assertOpen()
    return this.group.button(label, rawOptions)
  }

  row(rawOptions?: unknown): ScriptHudGroup {
    this.assertOpen()
    return this.group.row(rawOptions)
  }

  getReservedRect(): ScreenRect | null {
    if (this.removed || this.view.style.display === 'none') return null
    const width = this.view.offsetWidth
    const height = this.view.offsetHeight
    if (width <= 0 || height <= 0) return null
    const horizontalCenter = !this.align.endsWith('left') && !this.align.endsWith('right')
    const verticalCenter = !this.align.startsWith('top') && !this.align.startsWith('bottom')
    const x = this.view.offsetLeft - (horizontalCenter ? width / 2 : 0)
    const y = this.view.offsetTop - (verticalCenter ? height / 2 : 0)
    return { x, y, width, height }
  }

  remove(): void {
    if (this.removed) return
    this.removed = true
    this.elements.clear()
    this.view.remove()
    this.onRemove()
    this.onLayoutChange?.()
  }

  private assertOpen(): void {
    if (this.removed) throw new Error('HUD removed.')
  }
}

abstract class ScriptHudElement {
  readonly __codefunHandle = true as const

  constructor(
    protected readonly node: HTMLElement,
    private readonly dispose: () => void,
  ) {}

  remove(): void {
    if (!this.node.isConnected) return
    this.node.remove()
    this.dispose()
  }
}

export class ScriptHudText extends ScriptHudElement {
  constructor(
    node: HTMLElement,
    private readonly label: HTMLElement,
    onRemove: () => void,
  ) {
    super(node, onRemove)
  }

  set(value: unknown): void {
    this.label.textContent = asString(value)
  }
}

export class ScriptHudBar extends ScriptHudElement {
  private maxValue: number

  constructor(
    node: HTMLElement,
    private readonly fill: HTMLDivElement,
    max: number,
    onRemove: () => void,
  ) {
    super(node, onRemove)
    this.maxValue = Math.max(1, max)
  }

  set(value: unknown, max?: unknown): void {
    if (max !== undefined) this.maxValue = Math.max(1, asNumber(max, 1))
    const ratio = Math.max(0, Math.min(1, asNumber(value, 0) / this.maxValue))
    this.fill.style.width = `${ratio * 100}%`
  }
}

export class ScriptHudImage extends ScriptHudElement {
  constructor(node: HTMLImageElement, onRemove: () => void) {
    super(node, onRemove)
  }

  set(src: unknown): void {
    ;(this.node as HTMLImageElement).src = asString(src)
  }
}

export class ScriptHudIcon extends ScriptHudElement {
  constructor(
    node: HTMLImageElement,
    private readonly resolve: (name: string) => string | undefined,
    onRemove: () => void,
  ) {
    super(node, onRemove)
  }

  set(name: unknown): void {
    const image = this.resolve(asString(name))
    const node = this.node as HTMLImageElement
    if (image) {
      node.src = image
      node.style.display = 'block'
    } else {
      node.style.display = 'none'
    }
  }
}

export class ScriptHudButton extends ScriptHudElement {
  constructor(node: HTMLButtonElement, onRemove: () => void) {
    super(node, onRemove)
  }

  set(label: unknown): void {
    ;(this.node as HTMLButtonElement).textContent = asString(label)
  }
}
