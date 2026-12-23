import { loadCharSets, randomAppearance } from './chars'
import { loadMe, saveMe } from './identity'
import { DEFAULT_APPEARANCE, type NpcAppearance } from './npcs'

const STORAGE_KEY = 'codefun.player.appearance'

function normalizeAppearance(value: unknown): NpcAppearance | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<NpcAppearance>
  if (
    typeof candidate.set !== 'string' ||
    !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(candidate.set) ||
    !candidate.layers ||
    typeof candidate.layers !== 'object' ||
    typeof candidate.layers['00Skin'] !== 'string'
  ) {
    return null
  }
  return {
    set: candidate.set,
    layers: { ...candidate.layers },
  }
}

/** Apparence du joueur, locale au navigateur pour l'instant. */
export function loadPlayerAppearance(): NpcAppearance {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_APPEARANCE
    const parsed: unknown = JSON.parse(raw)
    return normalizeAppearance(parsed) ?? DEFAULT_APPEARANCE
  } catch {
    return DEFAULT_APPEARANCE
  }
}

/**
 * Apparence sauvegardée, ou apparence aléatoire au premier démarrage.
 * Le tirage est ensuite persisté : le joueur garde son apparence aux reloads.
 */
export async function loadOrCreatePlayerAppearance(): Promise<NpcAppearance> {
  const me = await loadMe()
  const savedOnServer = normalizeAppearance(me?.appearance)
  if (savedOnServer) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedOnServer))
    } catch {
      // cache local optionnel
    }
    if (me?.appearance?.set !== savedOnServer.set) {
      await saveMe({ appearance: savedOnServer })
    }
    return savedOnServer
  }

  const saved = loadPlayerAppearance()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw && normalizeAppearance(JSON.parse(raw))) {
      await saveMe({ appearance: saved })
      return saved
    }
  } catch {
    // localStorage indisponible : on continue avec le tirage aléatoire.
  }

  try {
    const generated = randomAppearance(await loadCharSets())
    if (generated) {
      await savePlayerAppearance(generated)
      return generated
    }
  } catch {
    // Bibliothèque de personnages indisponible : apparence par défaut.
  }
  return DEFAULT_APPEARANCE
}

/** Persiste l'apparence sur le serveur, avec cache local de secours. */
export async function savePlayerAppearance(appearance: NpcAppearance): Promise<void> {
  const normalized = normalizeAppearance(appearance) ?? appearance
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
  } catch {
    // ignore
  }
  await saveMe({ appearance: normalized })
}
