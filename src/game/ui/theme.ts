import type { VarRecord } from '../variables'

/** Styles d'interface centralisés. Les valeurs peuvent être surchargées dans gamevars.uiTheme. */
export interface UiTheme {
  windowBackground: string
  windowBorder: string
  windowShadow: string
  windowRadius: string
  dialogBackground: string
  dialogBorder: string
  dialogShadow: string
  titleBackground: string
  titleBorder: string
  sectionBackground: string
  buttonBackground: string
  buttonBorder: string
  buttonShadow: string
  text: string
  textSoft: string
  accent: string
}

export const DEFAULT_UI_THEME: UiTheme = {
  windowBackground: 'linear-gradient(180deg, rgba(78,104,190,.96) 0%, rgba(32,48,118,.97) 34%, rgba(14,24,68,.98) 72%, rgba(7,13,42,.99) 100%)',
  windowBorder: '1px solid #f4f7ff',
  windowShadow: 'inset 0 0 0 1px #7e9bff, inset 0 0 0 2px rgba(7,12,36,.9), inset 0 1px 0 rgba(255,255,255,.25), 2px 2px 0 rgba(0,0,0,.55)',
  windowRadius: '3px',
  dialogBackground: 'linear-gradient(180deg, rgba(78,104,190,.96) 0%, rgba(32,48,118,.97) 34%, rgba(14,24,68,.98) 72%, rgba(7,13,42,.99) 100%)',
  dialogBorder: '1px solid #f4f7ff',
  dialogShadow: 'inset 0 0 0 1px #7e9bff, inset 0 0 0 2px rgba(7,12,36,.9), inset 0 1px 0 rgba(255,255,255,.25), 2px 2px 0 rgba(0,0,0,.55)',
  titleBackground: '#1b2b68',
  titleBorder: '2px solid #e8eeff',
  sectionBackground: '#0b1030',
  buttonBackground: '#243b86',
  buttonBorder: '2px solid #e8eeff',
  buttonShadow: '2px 2px 0 rgba(5,5,10,.5)',
  text: '#f4f4ff',
  textSoft: '#b8c6f0',
  accent: '#f5d76e',
}

export function resolveUiTheme(gameVars: VarRecord): UiTheme {
  const raw = gameVars.uiTheme
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_UI_THEME }
  const resolved = { ...DEFAULT_UI_THEME }
  for (const key of Object.keys(DEFAULT_UI_THEME) as Array<keyof UiTheme>) {
    const value = (raw as Record<string, unknown>)[key]
    if (typeof value === 'string') resolved[key] = value
  }
  return resolved
}

export function windowSkin(theme: UiTheme): string {
  return [
    `background:${theme.windowBackground}`,
    `border:${theme.windowBorder}`,
    `border-radius:${theme.windowRadius}`,
    `box-shadow:${theme.windowShadow}`,
  ].join(';')
}

export function dialogSkin(theme: UiTheme): string {
  return [
    `background:${theme.dialogBackground}`,
    `border:${theme.dialogBorder}`,
    `border-radius:${theme.windowRadius}`,
    `box-shadow:${theme.dialogShadow}`,
  ].join(';')
}

export function buttonSkin(theme: UiTheme): string {
  return [
    `background:${theme.buttonBackground}`,
    `border:${theme.buttonBorder}`,
    `box-shadow:${theme.buttonShadow}`,
  ].join(';')
}
