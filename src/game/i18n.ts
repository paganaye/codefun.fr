/** Catalogue de traduction chargé pour la langue courante. */
export interface TranslationEntry {
  key: string
  source: string
  /** Langue du texte source pour cette entrée. */
  sourceLanguage?: string
  /** Type de littéral d'origine. */
  literalType?: 'string' | 'number'
  /**
   * Rôle d'usage quand il est connu (`message`, `input`, `choice`, ...).
   * Sert surtout à trier les textes utiles dans un futur éditeur.
   */
  role?: string
  /** Contexte d'extraction : map, case, PNJ, script, ligne... */
  context?: TranslationContext
  /** Une entrée technique ne devrait pas être traduite. */
  translatable?: boolean
}

export interface TranslationContext {
  kind?: string
  game?: string
  map?: string
  cell?: string
  npc?: string
  script?: string
  function?: string
  line?: number
  column?: number
}

/** Fichier source généré par la compilation, toutes langues natives mélangées. */
export interface TranslationSourceFile {
  format: 'codefun-i18n-sources@1'
  game: string
  generatedAt: string
  entries: Record<string, TranslationEntry>
}

/** Overlay de traductions édité à la main. */
export interface TranslationOverlay {
  format?: 'codefun-i18n-translations@1'
  language: string
  sourceLanguage?: string
  strings: Record<string, string>
}

export interface TranslationFile {
  format: 'codefun-i18n@1'
  language: string
  sourceLanguage: string
  strings: Record<string, string>
}

let engineCatalog: Record<string, string> = {}
let gameCatalog: Record<string, string> = {}

export function setEngineTranslationCatalog(
  translations: Record<string, string>,
): void {
  engineCatalog = { ...translations }
}

export function setGameTranslationCatalog(
  translations: Record<string, string>,
): void {
  gameCatalog = { ...translations }
}

/** Traduit un texte de l'engine. Une clé absente renvoie la source. */
export function t(text: string, key?: string): string {
  if (!text) return text
  return engineCatalog[key ?? text] ?? text
}

/** Traduit un texte du jeu courant. Une clé absente renvoie la source. */
export function translateText(text: string, key?: string): string {
  if (!text) return text
  return gameCatalog[key ?? text] ?? text
}

/** Hash FNV-1a court et stable, partagé par l'extracteur et le runtime. */
export function stableTextHash(text: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}

/**
 * Identifiant d'une occurrence de littéral dans un script.
 * Le décalage `start` est celui du parser ; le hash invalide la traduction
 * si le texte source change.
 */
export function sourceOccurrenceKey(owner: string, start: number, source: string): string {
  return `${owner}:${start}:${stableTextHash(source)}`
}
