export type ItemCategory = string

export type EquipSlot = 'hand' | 'hat' | 'costume' | 'cape'

export interface ItemUse {
  type: 'heal'
  hp?: number
  mana?: number
}

export interface ItemDef {
  id: string
  name: string
  desc: string
  /** Icône UI ; absent = utiliser l'identifiant de l'item. */
  icon?: string
  /** Catégorie principale, une seule valeur choisie dans le schéma du jeu. */
  category?: string
  /** Facettes libres pour filtrer ou scripte ; ne remplace pas les booléens moteur. */
  tags?: string[]
  /** Prix d'achat. */
  price?: number
  /** Absent = l'item ne peut pas être vendu. */
  sellPrice?: number
  edible?: boolean
  cookable?: boolean
  equipSlots?: EquipSlot[]
  use?: ItemUse
  /** Utilisable depuis l'inventaire (Entrée). */
  tool?: boolean
  /** Données libres lisibles par les scripts (temps de pousse, récolte…). */
  custom?: Record<string, unknown>
}

export interface ItemFile {
  format: 'codefun-items@1'
  items: ItemDef[]
}

export interface ItemStack {
  id: string
  qty: number
}

export const DEFAULT_ITEM_LIST: ItemDef[] = [
  {
    id: 'potion',
    name: 'Potion',
    desc: 'Restores 20 HP. A reassuring red glow.',
    category: 'consumable',
    price: 10,
    sellPrice: 5,
    edible: true,
    use: { type: 'heal', hp: 20 },
  },
  {
    id: 'sword',
    name: 'Wooden Sword',
    desc: 'A training weapon. It cuts nothing.',
    category: 'equipment',
    price: 25,
    equipSlots: ['hand'],
  },
  {
    id: 'key',
    name: 'Rusty Key',
    desc: 'Opens a door, somewhere. Maybe.',
    category: 'quest',
    tags: ['key'],
  },
  {
    id: 'herb',
    name: 'Meadow Herb',
    desc: 'It smells like summer. Probably edible.',
    category: 'material',
    tags: ['ingredient'],
    price: 2,
    sellPrice: 1,
    edible: true,
    cookable: true,
  },
  {
    id: 'map',
    name: 'Island Map',
    desc: 'A rough parchment. The whole island fits on one page.',
    category: 'quest',
  },
  {
    id: 'feather',
    name: 'Gull Feather',
    desc: 'Found on the beach. No one claims it.',
    category: 'material',
    price: 1,
    sellPrice: 1,
  },
  {
    id: 'shovel',
    name: 'Shovel',
    desc: 'Press Enter to equip. Digs the grass in front of you.',
    category: 'tool',
    price: 30,
    equipSlots: ['hand'],
    tool: true,
  },
  {
    id: 'baton-gardien',
    name: 'Guardian Staff',
    desc: 'A simple wooden staff given by the Sage. It seems to be waiting for something.',
    category: 'equipment',
    equipSlots: ['hand'],
  },
  {
    id: 'key:ile-eveil',
    name: 'Key of the Island of Awakening',
    desc: 'A rusty key that opens the park gate of the Island of Awakening.',
    category: 'quest',
    tags: ['key'],
  },
  {
    id: 'fleur-lune',
    name: 'Moon Flower',
    desc: 'A small blue flower that opens only in soft light.',
    category: 'material',
    tags: ['flower', 'ingredient'],
  },
  {
    id: 'fleur-braise',
    name: 'Ember Flower',
    desc: 'A red flower whose petals feel warm.',
    category: 'material',
    tags: ['flower', 'ingredient'],
  },
  {
    id: 'fleur-blanche',
    name: 'White Flower',
    desc: 'A small white flower, simple and bright.',
    category: 'material',
    tags: ['flower', 'ingredient'],
  },
  {
    id: 'bois',
    name: 'Workshop Wood',
    desc: 'A clean piece of wood, ready to be cut.',
    category: 'material',
    tags: ['wood'],
  },
  {
    id: 'ferraille',
    name: 'Scrap Metal',
    desc: 'A piece of metal salvaged by Brune. Useful for machines.',
    category: 'material',
    tags: ['metal'],
  },
  {
    id: 'dent-de-roue',
    name: 'Wheel Tooth',
    desc: 'A solid wooden cog cut for the Workshops great wheel.',
    category: 'quest',
  },
  {
    id: 'ble',
    name: 'Sac de blé',
    desc: 'Un sac de blé prêt à être vendu ou cuisiné.',
    icon: 'herb',
    category: 'material',
    tags: ['ingredient'],
    price: 5,
    sellPrice: 2,
    cookable: true,
  },
  {
    id: 'mais',
    name: 'Sac de maïs',
    desc: 'Un sac de maïs doré.',
    icon: 'herb',
    category: 'material',
    tags: ['ingredient'],
    price: 5,
    sellPrice: 2,
    cookable: true,
  },
  {
    id: 'pomme',
    name: 'Pomme',
    desc: 'Une pomme fraîche. Croquante.',
    icon: 'herb',
    category: 'consumable',
    tags: ['fruit', 'ingredient'],
    price: 1,
    sellPrice: 1,
    edible: true,
    cookable: true,
  },
  {
    id: 'eclat-vesper',
    name: 'Shard of Vesper',
    desc: 'A warm, glowing fragment taken from the repaired great wheel.',
    category: 'quest',
  },
]

/** Prochain identifiant d'item séquentiel libre (`item_1`, `item_2`, ...). */
export function nextItemId(items: ItemDef[]): string {
  let index = 1
  while (items.some((item) => item.id === `item_${index}`)) index += 1
  return `item_${index}`
}

export function indexItems(items: ItemDef[]): Record<string, ItemDef> {
  return Object.fromEntries(items.map((item) => [item.id, item]))
}

/** Registre runtime, remplacé par les items du jeu au chargement. */
export let ITEMS: Record<string, ItemDef> = indexItems(DEFAULT_ITEM_LIST)

export function setItems(items: ItemDef[]): void {
  ITEMS = indexItems(items.length ? items : DEFAULT_ITEM_LIST)
}

export const STARTING_ITEMS: ItemStack[] = [
  { id: 'potion', qty: 2 },
  { id: 'sword', qty: 1 },
  { id: 'herb', qty: 1 },
  { id: 'map', qty: 1 },
  { id: 'feather', qty: 1 },
  { id: 'shovel', qty: 1 },
]

export const STARTING_GOLD = 120
