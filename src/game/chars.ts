/**
 * Bibliothèque de personnages servie par `/api/chars` et tirage
 * d'apparences aléatoires.
 */

import { authHeaders } from '@/game/identity'
import { withGameVersion } from '@/game/gameVersion'
import type { NpcAppearance } from '@/game/npcs'
import type { ImageColors } from '@/game/imageColors'

export interface CharLayer {
  folder: string
  width: number
  height: number
  variants: number
  backed: boolean
  files: string[]
}

/** Profil de passage d'une frame source 32×32 à une frame 32×64. */
export interface CharGeometry {
  from: [number, number]
  to: [number, number]
  x: number[]
  y: number[]
}

export interface CharClip {
  /** Ligne physique dans la planche. */
  row: number
  /** Nombre de colonnes utilisées par ce clip. */
  frames: number
  fps?: number
  loop?: boolean
}

export interface CharClips {
  format: 'codefun-charset@1' | 'codefun-charset@2'
  id?: string
  name?: string
  frameWidth: number
  frameHeight: number
  variants: Record<string, CharClip>
}

export interface CharSet {
  id: string
  name: string
  geometry: CharGeometry | null
  clips: CharClips | null
  layers: CharLayer[]
  /** Couleurs UI précalculées par dossier de couche et nom de fichier. */
  colors?: Record<string, Record<string, ImageColors>>
}

type Gender = 'man' | 'woman'

/** Fichiers techniques à ne jamais tirer pour un PNJ. */
const SKIP_SKIN = /mannequin|no-hair-shadow/
/** Tenues de bain/sous-vêtements : trop anecdotiques pour un PNJ aléatoire. */
const SKIP_COSTUME = /underwear|swimsuit|bikini|bath-towel|towel/

/** Probabilité d'ajouter chaque accessoire facultatif. */
const ACCESSORIES: Array<{ folder: string; chance: number }> = [
  { folder: '05Hat', chance: 0.3 },
  { folder: '06Glasses', chance: 0.2 },
  { folder: '07Cloak', chance: 0.25 },
  { folder: '08Makeup', chance: 0.12 },
  { folder: '09Beard', chance: 0.2 },
  { folder: '10Ear', chance: 0.15 },
  { folder: '11Tail', chance: 0.12 },
  { folder: '12Item', chance: 0.15 },
]

const charSetsPromises = new Map<string, Promise<CharSet[]>>()

/** Oublie le cache local après une création ou une retouche de couche. */
export function invalidateCharSets(gameId = 'g2'): void {
  charSetsPromises.delete(gameId)
}

/** Charge la bibliothèque d'un jeu une seule fois (partagée par l'éditeur et les PNJ). */
export function loadCharSets(gameId = 'g2'): Promise<CharSet[]> {
  let promise = charSetsPromises.get(gameId)
  if (!promise) {
    promise = fetchCharSets(gameId).catch((cause: unknown) => {
      charSetsPromises.delete(gameId)
      throw cause
    })
    charSetsPromises.set(gameId, promise)
  }
  return promise
}

/** Crée une couche PNG vide dans la surcharge du jeu. */
export async function createCharLayerFile(
  gameId: string,
  setId: string,
  folder: string,
  fileName: string,
): Promise<boolean> {
  const canvas = document.createElement('canvas')
  canvas.width = 96
  canvas.height = 128
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), 'image/png')
  })
  if (!blob) return false
  const url = withGameVersion(`/api/chars/${encodeURIComponent(setId)}/${encodeURIComponent(folder)}/${encodeURIComponent(fileName)}?game=${encodeURIComponent(gameId)}&create=1`)
  try {
    const response = await fetch(url, {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'image/png' }),
      body: blob,
    })
    return response.ok
  } catch {
    return false
  }
}

async function fetchCharSets(gameId: string): Promise<CharSet[]> {
  const response = await fetch(withGameVersion(`/api/chars?game=${encodeURIComponent(gameId)}`), {
    cache: 'no-store',
  })
  const text = await response.text()
  let payload: { sets?: CharSet[]; error?: string } = {}
  try {
    payload = text ? JSON.parse(text) : {}
  } catch {
    throw new Error('Réponse invalide de /api/chars. Recharge la page.')
  }
  if (!response.ok) {
    if (payload.error === 'route inconnue') {
      throw new Error('Route /api/chars absente : redémarrer le serveur API.')
    }
    throw new Error(payload.error ?? 'Impossible de charger la bibliothèque de personnages.')
  }
  return payload.sets ?? []
}

function pick<T>(items: T[]): T | undefined {
  if (!items.length) return undefined
  return items[Math.floor(Math.random() * items.length)]
}

function filesOf(set: CharSet, folder: string): string[] {
  const files = set.layers.find((layer) => layer.folder === folder)?.files ?? []
  return files.filter((file) => file !== 'none.png')
}

/** Fichiers d'une couche dont le préfixe correspond au genre tiré. */
function filesFor(files: string[], gender: Gender | null, prefix?: string): string[] {
  if (!gender || !prefix) return files
  const matched = files.filter((file) => file.startsWith(prefix))
  return matched.length ? matched : []
}

/** Couches cheveux/chapeau dont les variantes « cheveux sous chapeau » partagent le nom. */
const HAIR_HAT_PAIRS = [
  { hair: '03Hair', hat: '05Hat', hairHat: '03HairHat' },
  { hair: '06Hair', hat: '09Hat', hairHat: '07HairHat' },
] as const

function fileBaseName(file: string): string {
  return file.replace(/\.(png|json)$/i, '')
}

/** Fichier de même nom de base dans une autre couche (ex. `03Hair` → `03HairHat`). */
export function findEquivalentLayerFile(
  set: CharSet,
  folder: string,
  sourceFile: string,
): string | undefined {
  const base = fileBaseName(sourceFile)
  return filesOf(set, folder).find((file) => fileBaseName(file) === base)
}

/**
 * Couches réellement affichées : quand un chapeau est présent et qu'une variante
 * « cheveux sous chapeau » existe, elle remplace les cheveux normaux.
 */
export function effectiveAppearanceLayers(
  set: CharSet,
  layers: Record<string, string>,
): Record<string, string> {
  const next = { ...layers }
  for (const { hair, hat, hairHat } of HAIR_HAT_PAIRS) {
    if (!next[hat] || !next[hair]) continue
    const match = findEquivalentLayerFile(set, hairHat, next[hair])
    if (!match) continue
    next[hairHat] = match
    delete next[hair]
  }
  return next
}

/** Inverse : une variante « cheveux sous chapeau » redevient les cheveux choisis. */
export function canonicalAppearanceLayers(
  set: CharSet,
  layers: Record<string, string>,
): Record<string, string> {
  const next = { ...layers }
  for (const { hair, hairHat } of HAIR_HAT_PAIRS) {
    const hairHatFile = next[hairHat]
    if (!hairHatFile) continue
    if (!next[hair]) {
      const match = findEquivalentLayerFile(set, hair, hairHatFile)
      if (!match) continue
      next[hair] = match
    }
    delete next[hairHat]
  }
  return next
}

function pickAppearanceLayers(set: CharSet): Record<string, string> {
  const skins = filesOf(set, '00Skin').filter((file) => !SKIP_SKIN.test(file))
  if (!skins.length) return {}
  const genders = skins.filter((file) => /^(male|female)/.test(file))
  const skin = pick(genders.length ? genders : skins)
  if (!skin) return {}

  let gender: Gender | null = null
  if (skin.startsWith('male')) gender = 'man'
  else if (skin.startsWith('female')) gender = 'woman'
  else {
    const costumes = filesOf(set, '01Costume')
    const hasMan = costumes.some((file) => file.startsWith('man-'))
    const hasWoman = costumes.some((file) => file.startsWith('woman-'))
    if (hasMan && hasWoman) gender = Math.random() < 0.5 ? 'man' : 'woman'
  }

  const layers: Record<string, string> = { '00Skin': skin }

  const costumes = filesOf(set, '01Costume').filter((file) => !SKIP_COSTUME.test(file))
  const costume = pick(filesFor(costumes, gender, gender ? `${gender}-` : undefined))
  if (costume) layers['01Costume'] = costume

  const eyes = filesOf(set, '02Eye')
  const eyeChoices = gender
    ? eyes.filter(
        (file) =>
          file.startsWith(`${gender}-`) ||
          file.startsWith('shared-') ||
          file.startsWith('share-'),
      )
    : eyes
  const eye = pick(eyeChoices.length ? eyeChoices : eyes)
  if (eye) layers['02Eye'] = eye

  const hairChoices = filesFor(filesOf(set, '03Hair'), gender, gender ? `${gender}-` : undefined)
  const hair = pick(hairChoices)
  if (hair) layers['03Hair'] = hair

  const shadow = pick(filesOf(set, '13Shadow'))
  if (shadow) layers['13Shadow'] = shadow

  for (const { folder, chance } of ACCESSORIES) {
    if (Math.random() >= chance) continue
    // Pas de barbe sur un personnage féminin.
    if (folder === '09Beard' && gender === 'woman') continue
    const file = pick(filesOf(set, folder))
    if (file) layers[folder] = file
  }

  return layers
}

/** Couches aléatoires dans un set donné, sans changer le set. */
export function randomLayersForSet(set: CharSet): Record<string, string> | null {
  if (!set.layers.length) return null
  const layers = pickAppearanceLayers(set)
  return layers['00Skin'] ? layers : null
}

/** Apparence simple : un seul set, genres cohérents, accessoires facultatifs. */
export function randomAppearance(sets: CharSet[]): NpcAppearance | null {
  const set = pick(sets.filter((entry) => entry.layers.length > 0))
  if (!set) return null
  const layers = randomLayersForSet(set)
  if (!layers) return null
  return { set: set.id, layers: effectiveAppearanceLayers(set, layers) }
}
