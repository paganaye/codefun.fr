/**
 * Liste assemblée des fiches de personnages d'un jeu (format `codefun-npcs@3`).
 * L'apparence référence les assets de la bibliothèque `chars` du jeu : un set et un fichier par
 * catégorie (même forme que la sélection du CharacterEditor).
 * Le placement, le dialogue et le déplacement appartiennent à la map.
 */

import type { ImageColors } from './imageColors'

export interface NpcAppearance {
  /** Identifiant du set, ex. `pipoya`. */
  set: string
  /** Fichier choisi par catégorie ; catégorie absente = couche vide. */
  layers: Record<string, string>
}

export type NpcKind = 'char' | 'npc'

export interface Npc {
  id: string
  /** `char` = unique People character; `npc` = reusable Mob definition. */
  kind: NpcKind
  name: string
  /** Langue du nom du PNJ. Hérite du jeu si absente. */
  language?: string
  /** Library-only definition: usable by id, but not listed as a public NPC. */
  private?: boolean
  appearance: NpcAppearance
  /** Couleurs UI dérivées de l'avatar composé : fond et bordure. */
  colors?: ImageColors
  /** Catégorie choisie dans le schéma du jeu. */
  category?: string
  /** Tags choisis dans le schéma du jeu. */
  tags?: string[]
  /** Custom data statique lisible par les scripts. */
  custom?: Record<string, unknown>
}

export interface NpcFile {
  format: 'codefun-npcs@3'
  npcs: Npc[]
}

export const NPC_FORMAT = 'codefun-npcs@3' as const

/** Apparence par défaut : Pipoya classique 32×32 (frame logique 32×64). */
export const DEFAULT_APPEARANCE: NpcAppearance = {
  set: 'pipoya',
  layers: {
    '00Skin': 'male001-01.png',
    '01Costume': 'man-clothes001-general.png',
    '02Eye': 'man-eyes001.png',
    '03Hair': 'man-hair005-with-headband-01.png',
    '13Shadow': 'shadow1.png',
  },
}

export function emptyNpcFile(): NpcFile {
  return { format: NPC_FORMAT, npcs: [] }
}

/** Nouvelle fiche : apparence par défaut de l'éditeur. */
export function emptyNpc(id: string, index: number, kind: NpcKind = 'npc'): Npc {
  return {
    id,
    kind,
    name: `NPC ${index}`,
    appearance: { set: DEFAULT_APPEARANCE.set, layers: { ...DEFAULT_APPEARANCE.layers } },
  }
}

/** Identifiant séquentiel stable : `char1`, `char2`... ou `npc1`, `npc2`... */
export function newNpcId(kind: NpcKind, existing: Iterable<string>): string {
  const taken = new Set(existing)
  const prefix = kind === 'char' ? 'char' : 'npc'
  let index = 1
  while (taken.has(`${prefix}${index}`)) index += 1
  return `${prefix}${index}`
}
