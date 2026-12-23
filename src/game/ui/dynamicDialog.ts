import { GAME_FONT, GAME_FONT_SIZE, VIEW_H, VIEW_W } from '@/AppConsts'
import type { ScreenRect } from '../focusArea'
import { isDomElement, onGameWindow } from '../windowEvents'
import { createAdvanceArrow } from './arrow'
import { DEFAULT_UI_THEME, dialogSkin, type UiTheme } from './theme'

export interface DynamicNumberOptions {
  min?: number
  max?: number
  value?: number
  help?: string
}

/** Numeric flow read by the script interpreter. */
export class DynamicNumberField {
  readonly __codefunFlow = true as const

  constructor(
    readonly input: HTMLInputElement,
    private readonly options: DynamicNumberOptions,
  ) {}

  read(): number {
    const min = this.options.min ?? 0
    const max = this.options.max ?? 99
    const value = Math.round(Number(this.input.value))
    if (!Number.isFinite(value)) return min
    return Math.min(max, Math.max(min, value))
  }
}

/** Boolean flow that is true only for the current click event. */
export class DynamicButtonField {
  readonly __codefunFlow = true as const
  active = false

  constructor(readonly label: string) {}

  read(): boolean {
    return this.active
  }
}

/** Mutable text in a dynamic dialog. */
export class DynamicTextField {
  readonly __codefunHandle = true as const

  constructor(private readonly node: HTMLDivElement) {}

  set(label: string): void {
    this.node.textContent = label
  }
}

/** Dynamic dialog tab. */
export class DynamicDialogTab {
  readonly __codefunHandle = true as const
  visible = true
  clickable = true
  readonly numbers: DynamicNumberField[] = []
  readonly buttons: DynamicButtonField[] = []
  readonly choices: DynamicButtonField[] = []
  readonly textNodes: HTMLDivElement[] = []
  readonly numberNodes: HTMLDivElement[] = []
  readonly choiceNodes: HTMLButtonElement[] = []
  readonly buttonNodes: HTMLButtonElement[] = []
  readonly choicesEl: HTMLDivElement

  constructor(
    private readonly dialog: DynamicDialog,
    public label: string,
  ) {
    this.choicesEl = document.createElement('div')
    this.choicesEl.style.cssText = [
      'display:grid',
      'grid-template-columns:repeat(2, minmax(0, 1fr))',
      'gap:6px',
      'width:100%',
    ].join(';')
  }

  /** Switch to this tab when the dialog has several pages. */
  select(): void {
    this.dialog.selectTab(this)
  }

  /** Show or hide every action button owned by this tab. */
  setButtonsVisible(visible: boolean): void {
    for (const node of this.buttonNodes) node.style.display = visible ? '' : 'none'
    for (const node of this.choiceNodes) node.style.display = visible ? '' : 'none'
    this.dialog.renderCurrentTab()
  }

  text(label: string): DynamicTextField {
    const row = document.createElement('div')
    row.textContent = label
    row.style.cssText = [
      'padding:1px 2px',
      'border:0',
      'background:transparent',
      'color:#e8eeff',
      'line-height:1.35',
      'white-space:pre-wrap',
    ].join(';')
    this.textNodes.push(row)
    if (this.dialog.activeTab === this) this.dialog.renderCurrentTab()
    return new DynamicTextField(row)
  }

  number(label: string, options: DynamicNumberOptions = {}): DynamicNumberField {
    const row = document.createElement('label')
    row.style.cssText = [
      'display:grid',
      'grid-template-columns:minmax(0,1fr) 64px',
      'gap:8px',
      'align-items:center',
      'padding:6px 8px',
      'border:1px solid rgba(232,238,255,.18)',
      'background:rgba(8,13,36,.35)',
    ].join(';')

    const text = document.createElement('span')
    text.textContent = label

    const input = document.createElement('input')
    input.type = 'number'
    input.min = String(options.min ?? 0)
    input.max = String(options.max ?? 99)
    input.step = '1'
    input.value = String(options.value ?? 0)
    input.style.cssText = [
      'width:100%',
      'box-sizing:border-box',
      'padding:2px 4px',
      'background:#080d24',
      'border:2px solid #f5d76e',
      'color:#f4f4ff',
      'font:inherit',
      'text-align:right',
    ].join(';')

    row.append(text, input)
    const help = document.createElement('div')
    help.textContent = options.help ?? ''
    help.style.cssText = 'grid-column:1 / -1;color:#b8c6f0;font-size:0.85em;min-height:1em;'
    if (options.help) row.append(help)

    input.addEventListener('input', () => {
      this.dialog.clearError()
      // Let scripts react to a typed value without waiting for a button.
      this.dialog.resolveEvent()
    })
    input.addEventListener('change', () => {
      input.value = String(this.readNumber(input, options))
    })

    const field = new DynamicNumberField(input, options)
    const wrapper = document.createElement('div')
    wrapper.style.cssText = 'display:flex;flex-direction:column;gap:2px;'
    wrapper.append(row)
    this.numbers.push(field)
    this.numberNodes.push(wrapper)
    if (this.dialog.activeTab === this) this.dialog.renderCurrentTab()
    return field
  }

  /** Clickable choice rendered in the tab content. */
  choice(label: string, iconUrl?: string): DynamicButtonField {
    const button = document.createElement('button')
    button.type = 'button'
    button.title = label
    button.style.cssText = [
      'display:flex',
      'align-items:center',
      'gap:6px',
      'width:100%',
      'min-width:0',
      'padding:5px 7px',
      'background:rgba(8,13,36,.35)',
      'border:1px solid rgba(232,238,255,.18)',
      'color:#fff6ce',
      'font:inherit',
      'text-align:left',
      'cursor:pointer',
    ].join(';')

    if (iconUrl) {
      const icon = document.createElement('img')
      icon.src = iconUrl
      icon.alt = ''
      icon.style.cssText = [
        'width:24px',
        'height:24px',
        'flex:0 0 24px',
        'object-fit:contain',
        'image-rendering:pixelated',
      ].join(';')
      button.append(icon)
    }

    const text = document.createElement('span')
    text.textContent = label
    text.style.cssText = 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
    button.append(text)

    const field = new DynamicButtonField(label)
    button.addEventListener('click', () => {
      this.dialog.clearError()
      field.active = true
      this.dialog.resolveEvent()
    })
    this.choices.push(field)
    this.choiceNodes.push(button)
    this.choicesEl.append(button)
    if (this.dialog.activeTab === this) this.dialog.renderCurrentTab()
    return field
  }

  button(label: string, event?: string): DynamicButtonField {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.style.cssText = [
      'padding:6px 14px',
      `background:${this.dialog.theme.buttonBackground}`,
      `border:${this.dialog.theme.buttonBorder}`,
      `box-shadow:${this.dialog.theme.buttonShadow}`,
      'color:#f4f4ff',
      'font:inherit',
      'cursor:pointer',
    ].join(';')

    const field = new DynamicButtonField(label)
    button.addEventListener('click', () => {
      this.dialog.clearError()
      field.active = true
      if (event) this.dialog.emitEvent(event)
      else this.dialog.resolveEvent()
    })
    this.buttons.push(field)
    this.buttonNodes.push(button)
    if (this.dialog.activeTab === this) this.dialog.renderCurrentTab()
    return field
  }

  private readNumber(input: HTMLInputElement, options: DynamicNumberOptions): number {
    const min = options.min ?? 0
    const max = options.max ?? 99
    const value = Math.round(Number(input.value))
    if (!Number.isFinite(value)) return min
    return Math.min(max, Math.max(min, value))
  }
}

export type DynamicDialogAlign =
  | 'top-left' | 'top' | 'top-right'
  | 'left' | 'center' | 'right'
  | 'bottom-left' | 'bottom' | 'bottom-right'

export interface DynamicDialogOptions {
  align?: DynamicDialogAlign
  width?: number
  height?: number
  margin?: number
  title?: string | null
  /** Keeps the player HUD visible while the dialog is open. Defaults to false. */
  playerHud?: boolean
}

/** Form window built from a Codefun script. */
export class DynamicDialog {
  readonly __codefunHandle = true as const
  readonly view: HTMLDivElement
  readonly align: DynamicDialogAlign
  readonly playerHud: boolean
  open = false

  private readonly panel: HTMLDivElement
  private readonly tabBar: HTMLDivElement
  private readonly titleEl: HTMLDivElement
  private readonly content: HTMLDivElement
  private readonly actions: HTMLDivElement
  private readonly globalButtonNodes: HTMLButtonElement[] = []
  private readonly globalButtons: DynamicButtonField[] = []
  private readonly advanceField = new DynamicButtonField('Continue')
  private readonly advanceEl: HTMLSpanElement
  private autoAdvance = false
  private readonly errorEl: HTMLDivElement
  private readonly speakerEl: HTMLDivElement
  private readonly speakerPortrait: HTMLImageElement
  private readonly speakerName: HTMLSpanElement
  readonly tabs: DynamicDialogTab[] = []
  private readonly closeButtons: HTMLButtonElement[] = []
  activeTab: DynamicDialogTab | null = null
  private opened = false
  private closed = false
  private pendingWait: ((open: boolean) => void) | null = null
  private wakePending = false

  constructor(
    host: HTMLElement,
    title: string | null,
    private readonly onOpenChange?: (open: boolean) => void,
    options: DynamicDialogOptions = {},
    private readonly onEvent?: (event: string) => void,
    readonly theme: UiTheme = DEFAULT_UI_THEME,
    private readonly isBlocked?: () => boolean,
  ) {
    const align: DynamicDialogAlign = options.align ?? 'bottom'
    this.align = align
    this.playerHud = options.playerHud === true
    const margin = Math.max(0, Number.isFinite(options.margin) ? Number(options.margin) : 8)
    const width = Math.max(1, Math.min(
      Number.isFinite(options.width) ? Number(options.width) : 514,
      VIEW_W - margin * 2,
    ))
    const height = Math.max(1, Math.min(
      Number.isFinite(options.height) ? Number(options.height) : 200,
      VIEW_H - margin * 2,
    ))
    const vertical = align.startsWith('top') ? 'top' : align.startsWith('bottom') ? 'bottom' : 'center'
    const horizontal = align.endsWith('left') ? 'left' : align.endsWith('right') ? 'right' : 'center'
    this.view = document.createElement('div')
    this.view.id = 'game-dynamic-dialog'
    this.view.style.cssText = [
      'position:absolute',
      'inset:0',
      'display:none',
      'z-index:60',
      'pointer-events:none',
      `font-family:"${GAME_FONT}", monospace`,
      `font-size:${GAME_FONT_SIZE}px`,
      'line-height:1.25',
      'color:#f4f4ff',
    ].join(';')

    const backdrop = document.createElement('div')
    backdrop.style.cssText = [
      'position:absolute',
      'inset:0',
      vertical === 'top'
        ? 'background:linear-gradient(to bottom, rgba(5,5,15,.32), rgba(5,5,15,0) 62%)'
        : vertical === 'bottom'
          ? 'background:linear-gradient(to top, rgba(5,5,15,.32), rgba(5,5,15,0) 62%)'
          : 'background:rgba(5,5,15,.58)',
      'pointer-events:auto',
    ].join(';')
    this.view.append(backdrop)

    const wrap = document.createElement('div')
    this.panel = wrap
    const position: string[] = ['position:absolute', 'box-sizing:border-box',
      `width:${Math.round(width)}px`, `height:${Math.round(height)}px`]
    if (horizontal === 'left') position.push(`left:${margin}px`)
    else if (horizontal === 'right') position.push(`right:${margin}px`)
    else position.push('left:50%')
    if (vertical === 'top') position.push(`top:${margin}px`)
    else if (vertical === 'bottom') position.push(`bottom:${margin}px`)
    else position.push('top:50%')
    if (horizontal === 'center' && vertical === 'center') position.push('transform:translate(-50%,-50%)')
    else if (horizontal === 'center') position.push('transform:translateX(-50%)')
    else if (vertical === 'center') position.push('transform:translateY(-50%)')
    position.push(
      'display:flex',
      'flex-direction:column',
      dialogSkin(this.theme),
      'pointer-events:auto',
      'overflow:hidden',
    )
    wrap.style.cssText = position.join(';')

    const resolvedTitle = options.title !== undefined ? options.title : title
    this.titleEl = document.createElement('div')
    this.titleEl.textContent = resolvedTitle ?? ''
    this.titleEl.style.cssText = [
      'padding:10px 14px',
      `background:${this.theme.titleBackground}`,
      `border-bottom:${this.theme.titleBorder}`,
      `color:${this.theme.accent}`,
      'font-weight:bold',
      resolvedTitle === null ? 'display:none' : '',
    ].join(';')

    this.tabBar = document.createElement('div')
    this.tabBar.style.cssText = [
      'display:flex',
      'flex-direction:column',
      'flex:0 0 13ch',
      'min-height:0',
      'overflow-y:auto',
      'gap:3px',
      'padding:10px',
      'box-sizing:border-box',
      `background:${this.theme.sectionBackground}`,
      'border-right:2px solid rgba(232,238,255,.25)',
    ].join(';')

    const contentPanel = document.createElement('div')
    contentPanel.style.cssText = [
      'display:flex',
      'flex:1 1 auto',
      'flex-direction:column',
      'min-width:0',
      'min-height:0',
    ].join(';')

    this.content = document.createElement('div')
    this.content.style.cssText = [
      'display:flex',
      'flex:1 1 auto',
      'flex-direction:column',
      'gap:6px',
      'padding:10px',
      'min-height:0',
      'overflow:auto',
    ].join(';')

    this.actions = document.createElement('div')
    this.actions.style.cssText = [
      'display:flex',
      'flex-wrap:nowrap',
      'align-items:center',
      'justify-content:flex-end',
      'gap:8px',
      'padding:10px',
      'border-top:1px solid rgba(232,238,255,.25)',
    ].join(';')

    this.speakerEl = document.createElement('div')
    this.speakerEl.style.cssText = [
      'display:none',
      'flex-direction:column',
      'align-items:center',
      'gap:4px',
      'min-width:0',
      'margin-bottom:10px',
      'padding-bottom:10px',
      'border-bottom:1px solid rgba(232,238,255,.18)',
      'text-align:center',
    ].join(';')

    this.speakerPortrait = document.createElement('img')
    this.speakerPortrait.alt = ''
    this.speakerPortrait.style.cssText = [
      'width:48px',
      'height:48px',
      'object-fit:cover',
      'image-rendering:pixelated',
    ].join(';')

    this.speakerName = document.createElement('span')
    this.speakerName.style.cssText = [
      'overflow:hidden',
      'text-overflow:ellipsis',
      'white-space:nowrap',
      'color:#fff6ce',
    ].join(';')
    this.speakerEl.append(this.speakerPortrait, this.speakerName)

    this.errorEl = document.createElement('div')
    this.errorEl.style.cssText = [
      'display:none',
      'flex:1 1 auto',
      'min-width:0',
      'padding:6px 8px',
      'background:rgba(120,20,30,.55)',
      'border:1px solid #ff9aa8',
      'color:#ffd6dc',
      'white-space:nowrap',
      'overflow:hidden',
      'text-overflow:ellipsis',
      'align-self:center',
    ].join(';')

    const body = document.createElement('div')
    body.style.cssText = [
      'display:flex',
      'min-height:0',
      'flex:1 1 auto',
    ].join(';')
    contentPanel.append(this.content, this.actions)
    body.append(this.tabBar, contentPanel)
    wrap.append(this.titleEl, body)
    this.view.append(wrap)
    host.appendChild(this.view)

    this.advanceEl = createAdvanceArrow()
    this.advanceEl.style.cssText += ';line-height:1;padding:0 2px'
    this.panel.addEventListener('click', (event) => {
      if (!this.autoAdvance) return
      const target = event.target
      if (isDomElement(target) && target.closest('input, textarea, select, a')) return
      this.advanceField.active = true
      this.resolveEvent()
    })

    const onKey = (event: KeyboardEvent): void => {
      if (!this.open || this.isBlocked?.()) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        this.close()
      }
    }
    const removeKey = onGameWindow('keydown', onKey, true)
    this.view.addEventListener('remove', removeKey)
  }

  /** Index of the active tab in the current tab order. */
  getActiveTabIndex(): number {
    return this.activeTab ? this.tabs.indexOf(this.activeTab) : -1
  }

  /** True when the given tab is currently selected. */
  isTabActive(tab: DynamicDialogTab): boolean {
    return this.activeTab === tab
  }

  /** Selects a tab and refreshes the current page. */
  selectTab(tab: DynamicDialogTab): void {
    if (this.activeTab === tab || !this.tabs.includes(tab)) return
    this.activeTab = tab
    this.renderTabs()
    this.renderCurrentTab()
  }

  /** Enables or disables clicks on one tab. */
  setTabClickable(tab: DynamicDialogTab, clickable: boolean): void {
    if (!this.tabs.includes(tab) || tab.clickable === clickable) return
    tab.clickable = clickable
    this.renderTabs()
    this.renderCurrentTab()
  }

  /** Changes the label of one tab and refreshes the tab bar. */
  setTabLabel(tab: DynamicDialogTab, label: string): void {
    if (!this.tabs.includes(tab)) return
    tab.label = label
    this.renderTabs()
  }

  /** Shows or hides one tab. */
  setTabVisible(tab: DynamicDialogTab, visible: boolean): void {
    if (!this.tabs.includes(tab)) return
    tab.visible = visible
    if (!visible && this.activeTab === tab) {
      this.activeTab = this.tabs.find((item) => item.visible) ?? null
    }
    this.renderTabs()
    this.renderCurrentTab()
  }

  emitEvent(event: string): void {
    this.onEvent?.(event)
    const resolve = this.pendingWait
    if (resolve) {
      this.pendingWait = null
      resolve(true)
    } else {
      this.wakePending = true
    }
  }

  /** Hides or shows the whole tab column. */
  setTabsVisible(visible: boolean): void {
    this.tabBar.style.display = visible ? 'flex' : 'none'
  }

  /** Hides or shows one of the shared action buttons by label. */
  setActionVisible(label: string, visible: boolean): void {
    this.globalButtons.forEach((field, index) => {
      if (field.label !== label) return
      const node = this.globalButtonNodes[index]
      if (node) node.style.display = visible ? '' : 'none'
    })
    this.renderCurrentTab()
  }

  tab(label: string, index?: number): DynamicDialogTab {
    const tab = new DynamicDialogTab(this, label)
    const at = index === undefined || !Number.isFinite(index)
      ? this.tabs.length
      : Math.max(0, Math.min(this.tabs.length, Math.round(index)))
    this.tabs.splice(at, 0, tab)
    if (!this.activeTab) this.activeTab = tab
    this.renderTabs()
    return tab
  }

  /**
   * Flow field set when the player clicks anywhere while the dialog has no
   * real action button and at most one clickable tab.
   */
  advance(): DynamicButtonField {
    return this.advanceField
  }

  /** Action button shared by every tab; it wakes the script without closing. */
  action(label: string, title = label): DynamicButtonField {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.title = title
    button.style.cssText = [
      'padding:6px 14px',
      `background:${this.theme.buttonBackground}`,
      `border:${this.theme.buttonBorder}`,
      `box-shadow:${this.theme.buttonShadow}`,
      'color:#f4f4ff',
      'font:inherit',
      'cursor:pointer',
    ].join(';')
    const field = new DynamicButtonField(label)
    button.addEventListener('click', () => {
      this.clearError()
      field.active = true
      this.resolveEvent()
    })
    this.globalButtons.push(field)
    this.globalButtonNodes.push(button)
    if (this.open) this.renderCurrentTab()
    return field
  }

  /** Dialog button: closes the window, as requested by the API. */
  button(label: string): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.style.cssText = [
      'padding:6px 14px',
      'background:#3a1f43',
      'border:2px solid #e8eeff',
      'box-shadow:2px 2px 0 rgba(5,5,10,.5)',
      'color:#f4f4ff',
      'font:inherit',
      'cursor:pointer',
    ].join(';')
    button.addEventListener('click', () => this.close())
    this.closeButtons.push(button)
    this.actions.append(button)
    return button
  }

  async isOpen(): Promise<boolean> {
    if (this.closed) return false
    this.show()
    this.clearButtonEvents()
    if (this.wakePending) {
      this.wakePending = false
      return true
    }
    return new Promise((resolve) => {
      this.pendingWait = resolve
    })
  }

  /** Rectangle occupé par le panneau, en pixels logiques. */
  getReservedRect(): ScreenRect | null {
    if (!this.open) return null
    const width = this.panel.offsetWidth
    const height = this.panel.offsetHeight
    if (width <= 0 || height <= 0) return null
    const horizontalCenter = !this.align.endsWith('left') && !this.align.endsWith('right')
    const verticalCenter = !this.align.startsWith('top') && !this.align.startsWith('bottom')
    return {
      x: this.panel.offsetLeft - (horizontalCenter ? width / 2 : 0),
      y: this.panel.offsetTop - (verticalCenter ? height / 2 : 0),
      width,
      height,
    }
  }

  /** Height occupied by the panel at the top of the screen. */
  getTopInset(): number {
    return this.open && this.align.startsWith('top')
      ? this.panel.offsetTop + this.panel.offsetHeight
      : 0
  }

  /** Height occupied by the panel at the bottom of the screen. */
  getBottomInset(): number {
    return this.open && this.align.startsWith('bottom')
      ? VIEW_H - this.panel.offsetTop
      : 0
  }

  setPortrait(src: string, name = ''): void {
    this.speakerPortrait.src = src
    this.speakerPortrait.alt = name
    this.speakerName.textContent = name
    this.speakerName.title = name
    this.speakerEl.style.display = 'flex'
    this.renderTabs()
    this.renderCurrentTab()
  }

  error(message: string): void {
    this.errorEl.textContent = message
    this.errorEl.style.display = 'block'
  }

  clearError(): void {
    this.errorEl.textContent = ''
    this.errorEl.style.display = 'none'
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.open = false
    this.view.style.display = 'none'
    this.onOpenChange?.(false)
    const resolve = this.pendingWait
    this.pendingWait = null
    resolve?.(false)
  }

  destroy(): void {
    this.close()
    this.view.remove()
  }

  resolveEvent(): void {
    const resolve = this.pendingWait
    this.pendingWait = null
    if (resolve) resolve(true)
    else if (this.open) this.wakePending = true
  }

  private show(): void {
    if (this.opened) return
    this.opened = true
    this.open = true
    this.view.style.display = 'block'
    this.renderTabs()
    this.renderCurrentTab()
    this.onOpenChange?.(true)
  }

  private clearButtonEvents(): void {
    for (const tab of this.tabs) {
      for (const field of tab.buttons) field.active = false
      for (const field of tab.choices) field.active = false
    }
    for (const field of this.globalButtons) field.active = false
    this.advanceField.active = false
  }

  private renderTabs(): void {
    const buttons: HTMLButtonElement[] = []
    const clickableCount = this.tabs.filter((tab) => tab.visible && tab.clickable).length
    const showSelection = clickableCount > 1
    for (const tab of this.tabs) {
      if (!tab.visible) continue
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = tab.label
      button.disabled = !tab.clickable
      const selected = showSelection && tab.clickable && tab === this.activeTab
      button.style.cssText = [
        'display:block',
        'width:100%',
        'padding:4px 8px',
        'background:' + (selected ? '#3a5ac0' : 'transparent'),
        'border:2px solid ' + (selected ? '#f5d76e' : 'transparent'),
        'color:' + (tab.clickable ? '#ffffff' : '#7c8294'),
        'font:inherit',
        'text-align:left',
        'cursor:' + (tab.clickable ? 'pointer' : 'default'),
      ].join(';')
      button.addEventListener('click', () => {
        if (!tab.clickable || this.activeTab === tab) return
        this.activeTab = tab
        this.clearError()
        this.renderTabs()
        this.renderCurrentTab()
        this.resolveEvent()
      })
      buttons.push(button)
    }
    // Keep the portrait in the sidebar to leave room for error messages
    // in the action bar.
    this.tabBar.replaceChildren(this.speakerEl, ...buttons)
  }

  renderCurrentTab(): void {
    this.content.replaceChildren()
    this.actions.replaceChildren()
    if (!this.activeTab) return
    // Content and action nodes belong to the active tab.
    for (const value of this.activeTab.textNodes) this.content.append(value)
    if (this.activeTab.choices.length) this.content.append(this.activeTab.choicesEl)
    for (const value of this.activeTab.numberNodes) this.content.append(value)
    this.actions.append(this.errorEl)
    for (const value of this.activeTab.buttonNodes) this.actions.append(value)
    for (const value of this.globalButtonNodes) this.actions.append(value)
    for (const value of this.closeButtons) this.actions.append(value)

    const visibleButtons = [
      ...this.activeTab.buttonNodes,
      ...this.globalButtonNodes,
      ...this.closeButtons,
      ...this.activeTab.choiceNodes,
    ].filter((node) => node.style.display !== 'none')
    const clickableTabs = this.tabs.filter((tab) => tab.visible && tab.clickable).length
    this.autoAdvance =
      clickableTabs <= 1 &&
      visibleButtons.length === 0 &&
      this.activeTab.numberNodes.length === 0
    if (this.autoAdvance) this.actions.append(this.advanceEl)
    this.panel.style.cursor = this.autoAdvance ? 'pointer' : ''
  }
}
