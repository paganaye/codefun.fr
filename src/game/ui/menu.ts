import { GAME_FONT, GAME_FONT_SIZE } from '@/AppConsts'
import { DEFAULT_UI_THEME, dialogSkin, type UiTheme } from './theme'
import type { Input } from '../input'
import { t } from '../../i18n'

export interface MenuHero {
  name: string
  life?: number
  lifeMax?: number
  mana?: number
  manaMax?: number
  portrait: CanvasImageSource | null
}

export interface MenuEquipment {
  label: string
  value: string
}

export interface MenuQuest {
  label: string
  done: boolean
}

export interface MenuMap {
  name: string
  id: string
  regions: number
}

export interface MenuVolumes {
  music: number
  sound: number
}

export interface MenuContext {
  hero: () => MenuHero
  equipment: () => MenuEquipment[]
  quests: () => MenuQuest[]
  map: () => MenuMap
  volumes: () => MenuVolumes
  onVolumeChange: (kind: 'music' | 'sound', value: number) => void
  tileEdges: () => boolean
  onTileEdgesChange: (enabled: boolean) => void
  onInventory: () => void
  /** Créateur : affiche la page Debug dans le menu. */
  canEdit: boolean
  /** Réinitialise complètement la partie comme si elle n'avait jamais été jouée. */
  onResetGame: () => void
}

interface Command {
  id: string
  label: () => string
}

const COMMANDS: Command[] = [
  { id: 'groupe', label: () => t('Party', 'menu.party') },
  { id: 'inventaire', label: () => t('Inventory', 'menu.inventory') },
  { id: 'equipement', label: () => t('Equipment', 'menu.equipment') },
  { id: 'quetes', label: () => t('Quests', 'menu.quests') },
  { id: 'carte', label: () => t('Map', 'menu.map') },
  { id: 'options', label: () => t('Options', 'menu.options') },
  { id: 'fermer', label: () => t('Close', 'menu.close') },
]

/** Menu principal, dans l'esprit des fenêtres RPG Maker. */
export class Menu {
  readonly view: HTMLDivElement
  open = false

  private readonly buttons: HTMLButtonElement[] = []
  private readonly commands: Command[]
  private readonly info: HTMLDivElement
  private readonly portrait: HTMLCanvasElement
  private readonly infoBody: HTMLDivElement
  private readonly optionsPanel: HTMLDivElement
  private readonly debugPanel: HTMLDivElement
  private readonly musicInput: HTMLInputElement
  private readonly soundInput: HTMLInputElement
  private readonly musicValue: HTMLSpanElement
  private readonly soundValue: HTMLSpanElement
  private readonly tileEdgesInput: HTMLInputElement
  private selected = 0
  private time = 0

  constructor(
    host: HTMLElement,
    private readonly context: MenuContext,
    private readonly theme: UiTheme = DEFAULT_UI_THEME,
  ) {
    const menuCommands = [...COMMANDS]
    if (context.canEdit) {
      const closeIndex = menuCommands.findIndex((command) => command.id === 'fermer')
      const debug: Command = { id: 'debug', label: () => t('Debug', 'menu.debug') }
      if (closeIndex >= 0) menuCommands.splice(closeIndex, 0, debug)
      else menuCommands.push(debug)
    }
    this.commands = menuCommands
    this.view = document.createElement('div')
    this.view.id = 'game-menu'
    this.view.style.cssText = [
      'position:absolute',
      'inset:0',
      'display:none',
      'z-index:50',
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
      'background:rgba(5,5,15,.72)',
      'pointer-events:auto',
    ].join(';')
    backdrop.addEventListener('click', () => this.close())

    const wrap = document.createElement('div')
    // Grille fixe 40 x 25 caractères, dans l'esprit des fenêtres RPG Maker.
    wrap.style.cssText = [
      'position:absolute',
      'left:50%',
      'top:50%',
      'display:grid',
      'grid-template-columns:13ch minmax(0,1fr)',
      'gap:1ch',
      'width:min(544px, calc(100% - 24px))',
      'height:min(416px, calc(100% - 24px))',
      'transform:translate(-50%,-50%)',
      'pointer-events:auto',
    ].join(';')

    const commands = document.createElement('div')
    commands.style.cssText = [
      'width:auto',
      'min-width:0',
      'height:100%',
      'padding:10px',
      'box-sizing:border-box',
      dialogSkin(this.theme),
      'display:flex',
      'flex-direction:column',
      'gap:3px',
      'overflow:auto',
    ].join(';')

    this.commands.forEach((command, index) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = command.label()
      button.style.cssText = [
        'display:block',
        'width:100%',
        'padding:3px 8px',
        'border:2px solid transparent',
        'background:transparent',
        'color:#e8eeff',
        'font:inherit',
        'text-align:left',
        'cursor:pointer',
      ].join(';')
      button.addEventListener('click', () => {
        this.selected = index
        this.refresh()
        this.execute()
      })
      this.buttons.push(button)
      commands.appendChild(button)
    })

    const infoPanel = document.createElement('div')
    infoPanel.style.cssText = [
      'width:auto',
      'min-width:0',
      'height:100%',
      'padding:14px',
      'box-sizing:border-box',
      dialogSkin(this.theme),
      'overflow:auto',
    ].join(';')

    this.portrait = document.createElement('canvas')
    this.portrait.width = 64
    this.portrait.height = 64
    this.portrait.style.cssText = [
      'width:64px',
      'height:64px',
      'image-rendering:pixelated',
      'background:#0b1026',
      'border:2px solid #2b438f',
      'float:left',
      'margin:0 12px 8px 0',
    ].join(';')

    this.info = document.createElement('div')
    this.info.style.cssText = [
      'display:flex',
      'flex-direction:column',
      'gap:5px',
      'min-height:100%',
    ].join(';')

    this.infoBody = document.createElement('div')
    this.infoBody.style.cssText = 'color:#b8c6f0;white-space:pre-wrap;line-height:20px;'

    this.info.append(this.infoBody)

    this.optionsPanel = document.createElement('div')
    this.optionsPanel.style.cssText = [
      'display:none',
      'flex-direction:column',
      'gap:12px',
      'margin-top:14px',
      'color:#b8c6f0',
    ].join(';')

    const makeVolumeRow = (
      label: string,
      kind: 'music' | 'sound',
    ): { input: HTMLInputElement; value: HTMLSpanElement } => {
      const row = document.createElement('label')
      row.style.cssText = 'display:flex;align-items:center;gap:8px;'
      const text = document.createElement('span')
      text.textContent = label
      text.style.cssText = 'flex:0 0 7ch;'
      const input = document.createElement('input')
      input.type = 'range'
      input.min = '0'
      input.max = '100'
      input.step = '1'
      input.style.cssText = 'flex:1;accent-color:#f5d76e;'
      const value = document.createElement('span')
      value.style.cssText = 'flex:0 0 4ch;text-align:right;color:#fff6ce;'
      input.addEventListener('input', () => {
        const next = Number(input.value) / 100
        value.textContent = `${Math.round(next * 100)}%`
        this.context.onVolumeChange(kind, next)
      })
      input.addEventListener('keydown', (event) => event.stopPropagation())
      row.append(text, input, value)
      this.optionsPanel.appendChild(row)
      return { input, value }
    }

    const music = makeVolumeRow(t('Music', 'menu.options.music'), 'music')
    const sound = makeVolumeRow(t('Sound', 'menu.options.sound'), 'sound')
    this.musicInput = music.input
    this.musicValue = music.value
    this.soundInput = sound.input
    this.soundValue = sound.value

    const tileEdgesRow = document.createElement('label')
    tileEdgesRow.style.cssText = 'display:flex;align-items:center;gap:8px;color:#f4f4ff;'
    const tileEdgesInput = document.createElement('input')
    tileEdgesInput.type = 'checkbox'
    tileEdgesInput.style.cssText = 'accent-color:#f5d76e;'
    tileEdgesInput.addEventListener('change', () => this.context.onTileEdgesChange(tileEdgesInput.checked))
    tileEdgesInput.addEventListener('keydown', (event) => event.stopPropagation())
    const tileEdgesText = document.createElement('span')
    tileEdgesText.textContent = t('Darken ground tile edges', 'menu.options.tile_edges')
    tileEdgesRow.append(tileEdgesInput, tileEdgesText)
    const tileEdgesHelp = document.createElement('span')
    tileEdgesHelp.textContent = t('Darkens the right and bottom pixel of each ground tile.', 'menu.options.tile_edges_help')
    tileEdgesHelp.style.cssText = 'font-size:0.9em;color:#8d9dc8;'
    this.optionsPanel.append(tileEdgesRow, tileEdgesHelp)
    this.tileEdgesInput = tileEdgesInput
    this.info.append(this.optionsPanel)

    this.debugPanel = document.createElement('div')
    this.debugPanel.style.cssText = [
      'display:none',
      'flex-direction:column',
      'gap:10px',
      'margin-top:14px',
    ].join(';')
    const resetGame = document.createElement('button')
    resetGame.type = 'button'
    resetGame.textContent = t('Restart game', 'menu.debug.restart')
    resetGame.style.cssText = [
      'align-self:flex-start',
      'padding:6px 12px',
      'background:#3a1020',
      'border:2px solid #ff8a8a',
      'box-shadow:2px 2px 0 rgba(5,5,10,.5)',
      'color:#ffd0d0',
      'font:inherit',
      'cursor:pointer',
    ].join(';')
    resetGame.addEventListener('click', () => {
      this.close()
      this.context.onResetGame()
    })
    const resetHelp = document.createElement('div')
    resetHelp.textContent = t(
      'Clears the whole instance and starts over from the beginning.',
      'menu.debug.restart_help',
    )
    resetHelp.style.cssText = 'font-size:0.9em;color:#8d9dc8;'
    this.debugPanel.append(resetGame, resetHelp)
    this.info.append(this.debugPanel)

    infoPanel.append(this.portrait, this.info)
    wrap.append(commands, infoPanel)
    this.view.append(backdrop, wrap)
    host.appendChild(this.view)
  }

  layout(_viewW: number, _viewH: number): void {
    // Centrage géré en CSS.
  }

  toggle(): void {
    if (this.open) this.close()
    else this.openMenu()
  }

  openMenu(): void {
    this.open = true
    this.view.style.display = 'block'
    this.refresh()
  }

  close(): void {
    this.open = false
    this.view.style.display = 'none'
  }

  destroy(): void {
    this.view.remove()
  }

  private execute(): void {
    const command = this.commands[this.selected]
    if (!command) return
    if (command.id === 'inventaire') {
      this.close()
      this.context.onInventory()
      return
    }
    if (command.id === 'fermer') {
      this.close()
      return
    }
    // Les autres commandes affichent déjà leur contenu dans la fenêtre de droite.
    this.refresh()
  }

  private drawPortrait(image: CanvasImageSource | null): void {
    const context = this.portrait.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, this.portrait.width, this.portrait.height)
    context.imageSmoothingEnabled = false
    if (!image) return
    const source = image as CanvasImageSource & { width?: number; height?: number }
    const sourceWidth = Math.min(32, source.width ?? 32)
    const sourceHeight = Math.min(32, source.height ?? 32)
    context.drawImage(image, 0, 0, sourceWidth, sourceHeight, 0, 0, 64, 64)
  }

  private show(lines: string[], portrait: boolean): void {
    this.optionsPanel.style.display = 'none'
    this.debugPanel.style.display = 'none'
    this.portrait.style.display = portrait ? 'block' : 'none'
    if (portrait) this.drawPortrait(this.context.hero().portrait)
    this.infoBody.textContent = lines.join('\n')
  }

  private refresh(): void {
    this.buttons.forEach((button, index) => {
      const active = index === this.selected
      button.style.background = active ? '#3a5ac0' : 'transparent'
      button.style.borderColor = active ? '#f5d76e' : 'transparent'
      button.style.color = active ? '#fff6ce' : '#e8eeff'
    })

    const command = this.commands[this.selected]?.id
    const hero = this.context.hero()
    if (command === 'groupe') {
      const lines = [
        hero.name || t('Traveller', 'menu.party.traveller'),
        t('Party leader', 'menu.party.leader'),
        '',
      ]
      if (hero.life !== undefined && hero.lifeMax !== undefined) {
        lines.push(`${t('Life', 'menu.party.life')}   ${Math.max(0, Math.round(hero.life))}/${Math.round(hero.lifeMax)}`)
      }
      if (hero.mana !== undefined && hero.manaMax !== undefined) {
        lines.push(`${t('Mana', 'menu.party.mana')}  ${Math.max(0, Math.round(hero.mana))}/${Math.round(hero.manaMax)}`)
      }
      lines.push(
        '',
        t('You control a single hero for now.', 'menu.party.single'),
        t('Multiplayer will come later, then companions.', 'menu.party.future'),
      )
      this.show(lines, true)
      return
    }
    if (command === 'inventaire') {
      this.show([
        t('Inventory', 'menu.inventory.title'),
        '',
        t('Open the bag, items', 'menu.inventory.help1'),
        t('and the player gold.', 'menu.inventory.help2'),
        '',
        t('Press Enter to open.', 'menu.inventory.help3'),
      ], false)
      return
    }
    if (command === 'equipement') {
      const equipment = this.context.equipment()
      this.show(
        [
          t('Equipment', 'menu.equipment.title'),
          '',
          ...equipment.map((item) => `${item.label.padEnd(10, ' ')} ${item.value}`),
          '',
          t('Costume, hat and cape', 'menu.equipment.help1'),
          t('change the appearance.', 'menu.equipment.help2'),
        ],
        true,
      )
      return
    }
    if (command === 'quetes') {
      const quests = this.context.quests()
      this.show(
        [
          t('Quests', 'menu.quests.title'),
          '',
          ...(quests.length
            ? quests.map((quest) => `${quest.done ? '[X]' : '[ ]'} ${quest.label}`)
            : [t('No known quest.', 'menu.quests.empty')]),
        ],
        false,
      )
      return
    }
    if (command === 'carte') {
      const current = this.context.map()
      this.show(
        [
          t('Map', 'menu.map.title'),
          '',
          `${t('Region', 'menu.map.region')}: ${current.name}`,
          `${t('Map', 'menu.map.id')}: ${current.id}`,
          `${t('Regions', 'menu.map.regions')}: ${current.regions}`,
          '',
          t('Portals and markers', 'menu.map.help1'),
          t('will arrive here.', 'menu.map.help2'),
        ],
        false,
      )
      return
    }
    if (command === 'debug') {
      this.show(
        [
          t('Debug', 'menu.debug.title'),
          '',
          t('Creator tools for this instance.', 'menu.debug.help'),
        ],
        false,
      )
      this.debugPanel.style.display = 'flex'
      return
    }
    if (command === 'options') {
      this.show([t('Options', 'menu.options.title'), '', t('Player audio and display settings.', 'menu.options.help')], false)
      const volumes = this.context.volumes()
      this.musicInput.value = String(Math.round(volumes.music * 100))
      this.soundInput.value = String(Math.round(volumes.sound * 100))
      this.musicValue.textContent = `${Math.round(volumes.music * 100)}%`
      this.soundValue.textContent = `${Math.round(volumes.sound * 100)}%`
      this.tileEdgesInput.checked = this.context.tileEdges()
      this.optionsPanel.style.display = 'flex'
      return
    }
    this.show([t('Close', 'menu.close.title'), '', t('Return to the game.', 'menu.close.help')], false)
  }

  update(dt: number, input: Input): void {
    if (!this.open) return
    this.time += dt
    this.buttons[this.selected]!.style.opacity = Math.sin(this.time * 6) > -0.3 ? '1' : '0.65'

    if (input.wasPressed('cancel') || input.wasPressed('inventory')) {
      this.close()
      return
    }
    if (input.wasPressed('up')) {
      this.selected = (this.selected + this.commands.length - 1) % this.commands.length
      this.refresh()
    }
    if (input.wasPressed('down')) {
      this.selected = (this.selected + 1) % this.commands.length
      this.refresh()
    }
    if (input.wasPressed('interact')) this.execute()
  }
}
