import { GAME_FONT, GAME_FONT_SIZE } from '@/AppConsts'
import { toDataURL } from 'qrcode'
import { activeIdentity, createAccountShare, loadMe, saveMe, saveRecoveryEmail } from '../identity'
import { DEFAULT_UI_THEME, buttonSkin, dialogSkin, type UiTheme } from './theme'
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
  { id: 'restart', label: () => t('Restart game', 'menu.restart') },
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
  private readonly musicInput: HTMLInputElement
  private readonly soundInput: HTMLInputElement
  private readonly musicValue: HTMLSpanElement
  private readonly soundValue: HTMLSpanElement
  private readonly tileEdgesInput: HTMLInputElement
  private readonly accountNameInput: HTMLInputElement
  private readonly accountNameSave: HTMLButtonElement
  private readonly accountNameStatus: HTMLSpanElement
  private readonly accountEmailInput: HTMLInputElement
  private readonly accountEmailSave: HTMLButtonElement
  private readonly accountEmailStatus: HTMLSpanElement
  private readonly shareButton: HTMLButtonElement
  private readonly sharePanel: HTMLDivElement
  private readonly shareQr: HTMLImageElement
  private readonly shareCode: HTMLElement
  private readonly shareCopy: HTMLButtonElement
  private readonly shareStatus: HTMLSpanElement
  private shareLink = ''
  private selected = 0
  private time = 0

  constructor(
    host: HTMLElement,
    private readonly context: MenuContext,
    private readonly theme: UiTheme = DEFAULT_UI_THEME,
  ) {
    this.commands = [...COMMANDS]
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

    const accountSection = document.createElement('div')
    accountSection.style.cssText = [
      'display:flex',
      'flex-direction:column',
      'gap:10px',
      'margin-top:8px',
      'padding-top:10px',
      'border-top:2px solid rgba(232,238,255,.25)',
    ].join(';')

    const accountTitle = document.createElement('strong')
    accountTitle.textContent = t('User settings', 'menu.options.user_settings')
    accountTitle.style.cssText = 'color:#fff6ce;'
    const accountHint = document.createElement('span')
    accountHint.textContent = t(
      'Account name, recovery email and sharing for this account.',
      'menu.options.user_settings_help',
    )
    accountHint.style.cssText = 'font-size:0.9em;color:#8d9dc8;'
    accountSection.append(accountTitle, accountHint)

    const makeButton = (label: string): HTMLButtonElement => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = label
      button.style.cssText = [
        'padding:3px 10px',
        'color:#e8eeff',
        'font:inherit',
        'cursor:pointer',
        buttonSkin(this.theme),
      ].join(';')
      button.addEventListener('keydown', (event) => event.stopPropagation())
      return button
    }

    const makeStatus = (): HTMLSpanElement => {
      const status = document.createElement('span')
      status.style.cssText = 'min-height:1.2em;font-size:0.9em;color:#8d9dc8;'
      return status
    }

    const makeAccountField = (
      labelText: string,
      type: 'text' | 'email',
    ): { input: HTMLInputElement; save: HTMLButtonElement; status: HTMLSpanElement } => {
      const row = document.createElement('label')
      row.style.cssText = 'display:flex;flex-direction:column;gap:4px;color:#f4f4ff;'
      const text = document.createElement('span')
      text.textContent = labelText
      const line = document.createElement('div')
      line.style.cssText = 'display:flex;align-items:center;gap:6px;'
      const input = document.createElement('input')
      input.type = type
      input.autocomplete = 'off'
      input.spellcheck = false
      input.style.cssText = [
        'min-width:0',
        'flex:1',
        'padding:3px 6px',
        'border:2px solid #2b438f',
        'background:#0b1030',
        'color:#f4f4ff',
        'font:inherit',
        'box-sizing:border-box',
      ].join(';')
      const save = makeButton(t('Save', 'menu.options.save'))
      input.addEventListener('keydown', (event) => {
        event.stopPropagation()
        if (event.key === 'Enter') {
          event.preventDefault()
          save.click()
        }
      })
      const status = makeStatus()
      line.append(input, save)
      row.append(text, line, status)
      accountSection.appendChild(row)
      return { input, save, status }
    }

    const accountName = makeAccountField(
      t('Account name', 'menu.options.account_name'),
      'text',
    )
    this.accountNameInput = accountName.input
    this.accountNameSave = accountName.save
    this.accountNameStatus = accountName.status
    this.accountNameInput.maxLength = 40
    this.accountNameSave.addEventListener('click', () => void this.saveAccountName())

    const accountEmail = makeAccountField(
      t('Recovery email', 'menu.options.recovery_email'),
      'email',
    )
    this.accountEmailInput = accountEmail.input
    this.accountEmailSave = accountEmail.save
    this.accountEmailStatus = accountEmail.status
    this.accountEmailInput.maxLength = 254
    this.accountEmailSave.addEventListener('click', () => void this.saveRecoveryEmail())

    const shareRow = document.createElement('div')
    shareRow.style.cssText = 'display:flex;align-items:center;gap:8px;'
    this.shareButton = makeButton(t('Share account', 'menu.options.share'))
    this.shareButton.addEventListener('click', () => void this.createShareLink())
    this.shareStatus = makeStatus()
    shareRow.append(this.shareButton, this.shareStatus)
    accountSection.appendChild(shareRow)

    this.sharePanel = document.createElement('div')
    this.sharePanel.style.cssText = [
      'display:none',
      'flex-direction:column',
      'align-items:center',
      'gap:6px',
    ].join(';')
    this.shareQr = document.createElement('img')
    this.shareQr.alt = 'Account share QR code'
    this.shareQr.style.cssText = [
      'width:160px',
      'height:160px',
      'image-rendering:pixelated',
      'border:6px solid #fff',
      'box-sizing:border-box',
    ].join(';')
    const shareCodeRow = document.createElement('div')
    shareCodeRow.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:8px;'
    this.shareCode = document.createElement('code')
    this.shareCode.style.cssText = 'color:#fff6ce;font-family:monospace;letter-spacing:0.08em;'
    this.shareCopy = makeButton(t('Copy link', 'menu.options.copy_link'))
    this.shareCopy.addEventListener('click', () => void this.copyShareLink())
    shareCodeRow.append(this.shareCode, this.shareCopy)
    this.sharePanel.append(this.shareQr, shareCodeRow)
    accountSection.appendChild(this.sharePanel)

    this.optionsPanel.appendChild(accountSection)
    this.info.append(this.optionsPanel)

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

  /** Opens the engine menu directly on the account/share section. */
  openAccountSettings(): void {
    this.open = true
    this.view.style.display = 'block'
    const optionsIndex = this.commands.findIndex((command) => command.id === 'options')
    if (optionsIndex >= 0) this.selected = optionsIndex
    this.refresh()
    requestAnimationFrame(() => {
      const accountSection = this.optionsPanel.lastElementChild
      if (accountSection instanceof HTMLElement) {
        accountSection.scrollIntoView({ block: 'start' })
      }
    })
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
    if (command.id === 'restart') {
      this.close()
      this.context.onResetGame()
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
    if (command === 'restart') {
      this.show(
        [
          t('Restart game', 'menu.restart.title'),
          '',
          t('Clears the current save and starts over from the beginning.', 'menu.restart.help'),
        ],
        false,
      )
      return
    }
    if (command === 'options') {
      this.show([t('Options', 'menu.options.title'), '', t('Player audio, display and account settings.', 'menu.options.help')], false)
      const volumes = this.context.volumes()
      this.musicInput.value = String(Math.round(volumes.music * 100))
      this.soundInput.value = String(Math.round(volumes.sound * 100))
      this.musicValue.textContent = `${Math.round(volumes.music * 100)}%`
      this.soundValue.textContent = `${Math.round(volumes.sound * 100)}%`
      this.tileEdgesInput.checked = this.context.tileEdges()
      this.optionsPanel.style.display = 'flex'
      void this.refreshAccountSettings()
      return
    }
    this.show([t('Close', 'menu.close.title'), '', t('Return to the game.', 'menu.close.help')], false)
  }

  private setStatus(status: HTMLElement, text: string, error = false): void {
    status.textContent = text
    status.style.color = error ? '#ffb3b3' : '#8d9dc8'
  }

  private async refreshAccountSettings(): Promise<void> {
    this.accountNameInput.value = activeIdentity()?.label ?? ''
    const me = await loadMe()
    if (!me) return
    this.accountNameInput.value = me.name ?? ''
    this.accountEmailInput.value = me.email ?? ''
  }

  private async saveAccountName(): Promise<void> {
    const name = this.accountNameInput.value.trim()
    if (!name) {
      this.setStatus(this.accountNameStatus, 'Name cannot be empty.', true)
      return
    }
    this.accountNameSave.disabled = true
    this.setStatus(this.accountNameStatus, 'Saving...')
    const saved = await saveMe({ name })
    this.accountNameSave.disabled = false
    if (!saved) {
      this.setStatus(this.accountNameStatus, 'Could not rename the account.', true)
      return
    }
    this.accountNameInput.value = saved.name ?? name
    this.setStatus(this.accountNameStatus, 'Saved.')
  }

  private async saveRecoveryEmail(): Promise<void> {
    const email = this.accountEmailInput.value.trim()
    if (!email) {
      this.setStatus(this.accountEmailStatus, 'Enter an email address.', true)
      return
    }
    this.accountEmailSave.disabled = true
    this.setStatus(this.accountEmailStatus, 'Saving...')
    const result = await saveRecoveryEmail(email)
    this.accountEmailSave.disabled = false
    if (result === 'invalid-email') {
      this.setStatus(this.accountEmailStatus, 'Enter a valid email address.', true)
      return
    }
    if (result === 'email-in-use') {
      this.setStatus(
        this.accountEmailStatus,
        'That email is already used by another account.',
        true,
      )
      return
    }
    if (result === 'unavailable') {
      this.setStatus(this.accountEmailStatus, 'Could not save the recovery email.', true)
      return
    }
    this.accountEmailInput.value = email.toLowerCase()
    this.setStatus(this.accountEmailStatus, 'Saved.')
  }

  private async createShareLink(): Promise<void> {
    this.shareButton.disabled = true
    this.sharePanel.style.display = 'none'
    this.shareLink = ''
    this.setStatus(this.shareStatus, 'Creating share link...')
    const created = await createAccountShare()
    if (!created) {
      this.shareButton.disabled = false
      this.setStatus(this.shareStatus, 'Could not create a share link.', true)
      return
    }
    const url = new URL('/', window.location.origin)
    url.searchParams.set('account', created.code)
    this.shareLink = url.toString()
    this.shareCode.textContent = created.code.toUpperCase().match(/.{1,4}/g)?.join(' ') ?? ''
    try {
      this.shareQr.src = await toDataURL(this.shareLink, {
        width: 200,
        margin: 1,
        errorCorrectionLevel: 'M',
      })
      this.sharePanel.style.display = 'flex'
    } catch {
      this.shareButton.disabled = false
      this.setStatus(this.shareStatus, 'Could not render the QR code.', true)
      return
    }
    this.shareButton.disabled = false
    this.setStatus(this.shareStatus, 'Share link ready. It expires in 5 minutes.')
  }

  private async copyShareLink(): Promise<void> {
    if (!this.shareLink) return
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(this.shareLink)
      this.setStatus(this.shareStatus, 'Link copied.')
    } catch {
      this.setStatus(this.shareStatus, 'Copy is unavailable here. Use the QR code.', true)
    }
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
