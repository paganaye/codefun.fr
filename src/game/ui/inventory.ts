import { GAME_FONT, GAME_FONT_SIZE } from '@/AppConsts'
import { DEFAULT_UI_THEME, dialogSkin, type UiTheme } from './theme'
import { parseIconRef } from '../iconRef'
import { ITEMS } from '../items'
import type { GameState } from '../state'
import type { Input } from '../input'
import { t } from '../../i18n'

const COLS = 4
const ROWS = 2
const SLOT = 72
const GAP = 12
const GRID_X = 70
const GRID_Y = 64
const ICON = 64
const PER_PAGE = COLS * ROWS

interface SlotView {
  root: HTMLDivElement
  icon: HTMLImageElement
  count: HTMLSpanElement
}

/** Inventaire HTML, au même scale que le HUD et les dialogues. */
export class Inventory {
  readonly view: HTMLDivElement
  open = false

  private readonly backdrop: HTMLDivElement
  private readonly panel: HTMLDivElement
  private readonly slots: SlotView[] = []
  private readonly cursor: HTMLDivElement
  private readonly equipped: HTMLDivElement
  private readonly nameText: HTMLDivElement
  private readonly descText: HTMLDivElement
  private readonly goldText: HTMLDivElement
  private readonly coin: HTMLImageElement
  private readonly pageText: HTMLDivElement
  private selected = 0
  private time = 0

  constructor(
    host: HTMLElement,
    private readonly state: GameState,
    private readonly icons: Record<string, string>,
    theme: UiTheme = DEFAULT_UI_THEME,
  ) {
    this.view = document.createElement('div')
    this.view.id = 'game-inventory'
    this.view.style.cssText = [
      'position:absolute',
      'inset:0',
      'display:none',
      'z-index:40',
      'pointer-events:none',
      `font-family:"${GAME_FONT}", monospace`,
      `font-size:${GAME_FONT_SIZE}px`,
      'line-height:24px',
      'color:#f4f4ff',
    ].join(';')

    this.backdrop = document.createElement('div')
    this.backdrop.style.cssText = [
      'position:absolute',
      'inset:0',
      'background:rgba(5,5,15,.72)',
      'pointer-events:auto',
    ].join(';')
    this.backdrop.addEventListener('click', () => this.close())

    this.panel = document.createElement('div')
    this.panel.style.cssText = [
      'position:absolute',
      'left:50%',
      'top:50%',
      'width:464px',
      'height:384px',
      'transform:translate(-50%,-50%)',
      dialogSkin(theme),
      'box-sizing:border-box',
      'pointer-events:auto',
    ].join(';')
    this.panel.setAttribute('role', 'dialog')
    this.panel.setAttribute('aria-label', t('Inventory', 'inventory.aria'))

    const title = document.createElement('div')
    title.textContent = t('INVENTORY', 'inventory.title')
    title.style.cssText = 'position:absolute;left:16px;top:16px;'

    this.goldText = document.createElement('div')
    this.goldText.style.cssText = 'position:absolute;right:16px;top:16px;color:#f5d76e;'

    this.pageText = document.createElement('div')
    this.pageText.style.cssText = 'position:absolute;right:16px;top:40px;color:#9fb0e0;'

    this.coin = document.createElement('img')
    this.coin.width = 32
    this.coin.height = 32
    this.coin.style.cssText = 'position:absolute;right:144px;top:12px;image-rendering:pixelated;'
    if (this.icons.coin) this.coin.src = this.icons.coin

    const divider = document.createElement('div')
    divider.style.cssText = 'position:absolute;left:16px;right:16px;top:52px;height:1px;background:#3a5ac0;'

    this.panel.append(title, this.goldText, this.pageText, this.coin, divider)

    for (let i = 0; i < COLS * ROWS; i++) {
      const col = i % COLS
      const row = Math.floor(i / COLS)
      const x = GRID_X + col * (SLOT + GAP)
      const y = GRID_Y + row * (SLOT + GAP)

      const root = document.createElement('div')
      root.style.cssText = [
        'position:absolute',
        `left:${x}px`,
        `top:${y}px`,
        `width:${SLOT}px`,
        `height:${SLOT}px`,
        'background:#0a1130',
        'border:1px solid #2f478f',
        'box-sizing:border-box',
      ].join(';')

      const icon = document.createElement('img')
      icon.width = ICON
      icon.height = ICON
      icon.style.cssText = [
        'position:absolute',
        'left:50%',
        'top:50%',
        'width:64px',
        'height:64px',
        'transform:translate(-50%,-50%)',
        'image-rendering:pixelated',
        'display:none',
      ].join(';')

      const count = document.createElement('span')
      count.style.cssText = [
        'position:absolute',
        'right:4px',
        'bottom:2px',
        'color:#9fb0e0',
      ].join(';')

      root.append(icon, count)
      root.style.cursor = 'pointer'
      root.addEventListener('click', () => {
        this.selected = this.pageStart() + i
        this.refresh()
      })
      this.slots.push({ root, icon, count })
      this.panel.append(root)
    }

    this.cursor = document.createElement('div')
    this.cursor.style.cssText = [
      'position:absolute',
      'border:4px solid #fff',
      'box-sizing:border-box',
      'pointer-events:none',
    ].join(';')

    this.equipped = document.createElement('div')
    this.equipped.style.cssText = [
      'position:absolute',
      'border:3px solid #f5d76e',
      'box-sizing:border-box',
      'pointer-events:none',
      'display:none',
    ].join(';')

    this.nameText = document.createElement('div')
    this.nameText.style.cssText = 'position:absolute;left:20px;top:266px;color:#f5d76e;'

    this.descText = document.createElement('div')
    this.descText.style.cssText = [
      'position:absolute',
      'left:20px',
      'top:292px',
      'width:424px',
      'color:#9fb0e0',
      'line-height:24px',
      'white-space:pre-wrap',
    ].join(';')

    const hint = document.createElement('div')
    hint.textContent = t('←→ SELECT    I CLOSE', 'inventory.hint')
    hint.style.cssText = 'position:absolute;left:20px;top:352px;color:#9fb0e0;'

    this.panel.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault()
        const max = Math.max(this.state.items.length - 1, 0)
        const delta = event.deltaY > 0 ? COLS : -COLS
        this.selected = Math.max(0, Math.min(this.selected + delta, max))
        this.refresh()
      },
      { passive: false },
    )

    this.panel.append(this.cursor, this.equipped, this.nameText, this.descText, hint)
    this.view.append(this.backdrop, this.panel)
    host.appendChild(this.view)
  }

  layout(_viewW: number, _viewH: number): void {
    // Centrage géré en CSS.
  }

  toggle(): void {
    this.open = !this.open
    this.view.style.display = this.open ? 'block' : 'none'
    if (this.open) {
      this.selected = Math.min(this.selected, Math.max(this.state.items.length - 1, 0))
      this.refresh()
    }
  }

  close(): void {
    this.open = false
    this.view.style.display = 'none'
  }

  destroy(): void {
    this.view.remove()
  }

  private pageStart(): number {
    return Math.floor(this.selected / PER_PAGE) * PER_PAGE
  }

  refresh(): void {
    this.goldText.textContent = `${this.state.gold} G`
    const start = this.pageStart()
    const pages = Math.max(1, Math.ceil(this.state.items.length / PER_PAGE))
    this.pageText.textContent = pages > 1
      ? `${t('PAGE', 'inventory.page')} ${Math.floor(start / PER_PAGE) + 1}/${pages}`
      : ''

    this.slots.forEach((slot, i) => {
      const stack = this.state.items[start + i]
      slot.icon.style.display = 'none'
      slot.count.textContent = ''
      if (!stack) return
      const item = ITEMS[stack.id]
      const url = this.icons[parseIconRef(item?.icon ?? stack.id).id]
      if (url) {
        slot.icon.src = url
        slot.icon.style.display = 'block'
      }
      slot.count.textContent = `x${stack.qty}`
    })

    if (this.state.items.length === 0) {
      this.nameText.textContent = t('Empty bag', 'inventory.empty')
      this.descText.textContent = ''
    } else {
      const stack = this.state.items[this.selected]
      const def = stack ? ITEMS[stack.id] : undefined
      this.nameText.textContent = def && stack ? `${def.name}  x${stack.qty}` : '-'
      this.descText.textContent = def?.desc ?? ''
    }

    const slotIndex = this.selected - start
    const col = slotIndex % COLS
    const row = Math.floor(slotIndex / COLS)
    this.cursor.style.left = `${GRID_X + col * (SLOT + GAP) - 3}px`
    this.cursor.style.top = `${GRID_Y + row * (SLOT + GAP) - 3}px`
    this.cursor.style.width = `${SLOT + 6}px`
    this.cursor.style.height = `${SLOT + 6}px`

    const equippedIndex = this.state.items.findIndex((item) => item.id === this.state.activeTool)
    const equippedSlot = equippedIndex - start
    if (equippedIndex >= 0 && equippedSlot >= 0 && equippedSlot < this.slots.length) {
      const ecol = equippedSlot % COLS
      const erow = Math.floor(equippedSlot / COLS)
      this.equipped.style.display = 'block'
      this.equipped.style.left = `${GRID_X + ecol * (SLOT + GAP) - 5}px`
      this.equipped.style.top = `${GRID_Y + erow * (SLOT + GAP) - 5}px`
      this.equipped.style.width = `${SLOT + 10}px`
      this.equipped.style.height = `${SLOT + 10}px`
    } else {
      this.equipped.style.display = 'none'
    }
  }

  private equipSelected(): void {
    const stack = this.state.items[this.selected]
    const def = stack ? ITEMS[stack.id] : undefined
    if (!def?.tool) return
    this.state.activeTool = this.state.activeTool === def.id ? null : def.id
    this.refresh()
    this.close()
  }

  update(dt: number, input: Input): void {
    if (!this.open) return
    this.time += dt
    this.cursor.style.opacity = Math.sin(this.time * 6) > -0.3 ? '1' : '0.35'

    if (input.wasPressed('interact')) {
      this.equipSelected()
      return
    }

    const max = Math.max(this.state.items.length - 1, 0)
    let next = this.selected
    if (input.wasPressed('left')) next -= 1
    if (input.wasPressed('right')) next += 1
    if (input.wasPressed('up')) next -= COLS
    if (input.wasPressed('down')) next += COLS
    next = Math.max(0, Math.min(next, max))
    if (next !== this.selected) {
      this.selected = next
      this.refresh()
    }
  }
}
