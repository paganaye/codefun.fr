import type { NpcAppearance } from '@/game/npcs'

export interface CharEditRequest {
  setId: string
  folder: string
  file: string
  label: string
  backed: boolean
  variants: number
  /** Taille d'une frame source dans la planche (ex. 32×32). */
  cellWidth: number
  cellHeight: number
  variantNames?: string[]
  availableVariantNames?: string[]
  appearance?: NpcAppearance
}

/** Libellés des 15 catégories de couches, dans l'ordre d'affichage. */
export const LAYER_LABELS: Record<string, string> = {
  '00Body': 'Body',
  '01Body': 'Body',
  '00Head': 'Head',
  '02Head': 'Head',
  '00Skin': 'Skin',
  '01Shoes': 'Shoes',
  '03Shoes': 'Shoes',
  '01Costume': 'Costume',
  '04Costume': 'Costume',
  '02Eye': 'Eyes',
  '05Eye': 'Eyes',
  '03Hair': 'Hair',
  '06Hair': 'Hair',
  '03HairHat': 'Hair under hat',
  '07HairHat': 'Hair under hat',
  '04HairAdd': 'Strands',
  '08HairAdd': 'Strands',
  '05Hat': 'Hat',
  '09Hat': 'Hat',
  '06Glasses': 'Glasses',
  '10Glasses': 'Glasses',
  '07Cloak': 'Cape',
  '11Cloak': 'Cape',
  '08Makeup': 'Makeup',
  '12Makeup': 'Makeup',
  '09Beard': 'Beard',
  '13Beard': 'Beard',
  '10Ear': 'Ears',
  '14Ear': 'Ears',
  '11Tail': 'Tail',
  '15Tail': 'Tail',
  '12Item': 'Item',
  '16ItemLeft': 'Left hand',
  '17ItemRight': 'Right hand',
  '13Shadow': 'Shadow',
  '18Shadow': 'Shadow',
}

export const LAYER_ORDER: string[] = Object.keys(LAYER_LABELS)

export const SET_LABELS: Record<string, string> = {
  ball: 'Codefun Ball',
  children: 'Children',
  nekonin: 'Nekonin',
  oldman: 'Elderly',
  pipoya: 'Pipoya',
}

export function layerLabel(folder: string): string {
  return LAYER_LABELS[folder] ?? folder
}

export function layerOrder(folder: string): number {
  const index = LAYER_ORDER.indexOf(folder)
  return index === -1 ? LAYER_ORDER.length : index
}

/** Nom affiché : le suffixe `.png` n'apporte rien dans l'interface. */
export function displayName(file: string): string {
  return file.replace(/\.(png|json)$/i, '')
}

const VARIANT_POSES: Record<string, string> = {
  idle: 'Idle',
  walk: 'Walk',
  run: 'Run',
  jump: 'Jump',
  swim: 'Swim',
  crouch: 'Crouch',
  sit: 'Sit',
  lie: 'Lying',
  reach: 'Reach',
  strike: 'Strike',
  dig: 'Dig',
  fish: 'Fish',
  hammer: 'Hammer',
  punch: 'Punch',
}

const VARIANT_DIRECTIONS: Record<string, string> = {
  down: 'down',
  left: 'left',
  right: 'right',
  up: 'up',
}

/** Affiche un nom de variante en français, avec son nom de code entre parenthèses. */
export function variantDisplayName(name: string): string {
  const separator = name.lastIndexOf('_')
  if (separator <= 0) return name
  const pose = VARIANT_POSES[name.slice(0, separator)]
  const direction = VARIANT_DIRECTIONS[name.slice(separator + 1)]
  if (!pose || !direction) return name
  return `${pose} ${direction} (${name})`
}
