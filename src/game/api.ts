import { normalizeTileMeta, serializeTileMeta, type CodefunTileMeta } from './codefunPng'
import type { FilterOp, FilterPreviewRef } from './imageFilters'
import type { MapData, TileOverride, GameAsset } from './GameMap'
import type { Npc, NpcFile } from './npcs'
import type { ItemDef, ItemFile, ItemStack } from './items'
import type { VarRecord } from './variables'
import type { CustomVars } from './customVars'
import type { TranslationFile } from './i18n'
import { authHeaders } from './identity'
import { withGameVersion } from './gameVersion'
import { presenceClientId } from './realtime'
import type { InstancePatch } from './instancePatch'
import { isTileMeta } from '../../shared/tileMeta.ts'

export interface GameAssetsResponse {
  assets: GameAsset[]
}

export interface GameAssetCatalogResponse {
  assets: CodefunTileMeta[]
}

export interface GameMapMeta {
  id: string
  name: string
  file: string
}

export interface GameMeta {
  format: 'codefun-game@1'
  id: string
  name: string
  /** Short public presentation of the game. */
  description?: string
  /** Display name of the game's author. */
  author?: string
  /** Langue du texte source du jeu. */
  language?: string
  /** Jeux-librairies consultés après ce jeu pour résoudre les assets. */
  libraries?: Array<{ name: string; as: string }>
  ownerUid: string
  visibility: 'public' | 'private'
  createdAt: string
  updatedAt: string
  version: number
  mapChanges: 'personal' | 'shared'
  defaultMap: string
  gamevars: VarRecord
  playervars: VarRecord
  /** Editor-only schema for game-specific custom data. */
  customVars?: CustomVars
  /** Raw Game editor source kept when the current script is invalid. */
  scriptDraft?: string[]
  gameConsts?: Record<string, any>
  /** Effet jeu joué sur la case cliquée en mode jeu. */
  tileClickedEffect?: string
  script: string[]
  maps: GameMapMeta[]
}

export interface InstanceMapData {
  vars: VarRecord
  tiles: Record<string, TileOverride>
  /** Runtime variables of this map's mob instances, keyed by local instance id. */
  npcs?: Record<string, VarRecord>
}

export interface InstancePlayer {
  map: string
  x: number
  y: number
  floor: number
  facing: 'down' | 'left' | 'right' | 'up'
}

export interface InstanceData {
  format?: 'codefun-instance@3'
  game?: string
  user?: string
  gamevars: VarRecord
  maps: Record<string, InstanceMapData>
  /** Runtime variables of unique People characters, keyed by catalog id. */
  npcs?: Record<string, VarRecord>
  /** Runtime variables of libraries, keyed by canonical library name. */
  libraries?: Record<string, VarRecord>
  /** Position du joueur, sauvegardée avec l'état personnel du jeu. */
  player?: InstancePlayer
}

export interface MusicState {
  mapId: string
  assetId: string
  /** Horodatage de départ de la piste ; la position se déduit avec `Date.now()`. */
  startedAt: number
}

export interface UserGameData {
  format?: 'codefun-user-game@1'
  game?: string
  user?: string
  playervars: VarRecord
  visitedMaps: Record<string, boolean>
  enteredGame: boolean
  /** Inventaire propre à ce jeu et à ce joueur. */
  inventory: ItemStack[]
  /** Musique en cours et position, pour reprendre après un refresh. */
  musicState?: MusicState
}

export interface GameMapResponse {
  game: GameMeta
  map: MapData
  /** Droit d'écriture calculé par le serveur pour l'utilisateur courant. */
  canEdit: boolean
}

/**
 * `fetch(..., { keepalive: true })` est limité à 64 Ko par les navigateurs.
 * Au-delà, Chrome rejette la requête avec « Failed to fetch ». On ne garde
 * keepalive que pour les petits corps (fermeture d'onglet), pas pour une
 * carte complète qui dépasse vite cette limite.
 */
function canKeepAlive(body: string): boolean {
  return new TextEncoder().encode(body).byteLength <= 60_000
}

interface RequestFailureLabels {
  refused?: string
  failed?: string
}

async function request(
  url: string,
  init: RequestInit,
  labels: RequestFailureLabels,
): Promise<Response | null> {
  try {
    const response = await fetch(url, init)
    if (!response.ok) {
      if (labels.refused) console.warn(labels.refused, response.status, await response.text())
      return null
    }
    return response
  } catch (error) {
    if (labels.failed) console.warn(labels.failed, error)
    return null
  }
}

async function fetchJson<T>(url: string, init: RequestInit = {}): Promise<T | null> {
  const response = await request(url, init, {})
  if (!response) return null
  try {
    return (await response.json()) as T
  } catch {
    return null
  }
}

async function sendJson<T>(
  url: string,
  init: RequestInit,
  labels: RequestFailureLabels = {},
): Promise<T | null> {
  const response = await request(url, init, labels)
  if (!response) return null
  try {
    return (await response.json()) as T
  } catch (error) {
    if (labels.failed) console.warn(labels.failed, error)
    return null
  }
}

async function sendOk(
  url: string,
  init: RequestInit,
  labels: RequestFailureLabels = {},
): Promise<boolean> {
  return (await request(url, init, labels)) !== null
}

/** Charge le fichier de traduction d'une langue, ou null s'il n'existe pas. */
export async function loadTranslations(
  gameId: string,
  language: string,
): Promise<TranslationFile | null> {
  const file = await fetchJson<TranslationFile>(
    `/api/games/${encodeURIComponent(gameId)}/i18n/${encodeURIComponent(language)}`,
    { cache: 'no-store' },
  )
  return file && file.format === 'codefun-i18n@1' && file.strings ? file : null
}

/** Charge le catalogue compilé de l'engine, ou null s'il n'existe pas. */
export async function loadEngineTranslations(
  language: string,
): Promise<TranslationFile | null> {
  const file = await fetchJson<TranslationFile>(
    `/api/i18n/engine/${encodeURIComponent(language)}`,
    { cache: 'no-store' },
  )
  return file && file.format === 'codefun-i18n@1' && file.strings ? file : null
}

/** Charge un jeu depuis l'API ; null si le serveur ne répond pas. */
/** Liste les jeux disponibles (y compris les jeux-librairies). */
export async function loadGames(mine = false): Promise<GameMeta[]> {
  const body = await fetchJson<{ games?: GameMeta[] }>(
    mine ? '/api/games?mine=1' : '/api/games',
    {
      headers: authHeaders(),
      cache: 'no-store',
    },
  )
  return Array.isArray(body?.games) ? body.games : []
}

export interface GameVersion {
  version: number
  scope: string
  parent: number | null
  createdAt: string
  fileCount: number
  metadata?: unknown
}

export interface PublishGameResult {
  version: number
  scope: string
  createdAt: string
  changedCount: number
  unchangedCount: number
  deletedCount: number
  noChanges?: boolean
  pegiChanged?: boolean
  republished?: boolean
}

export interface GamePublication {
  format: 'codefun-publication@1'
  published: boolean
  version: number | null
  publishedAt: string | null
  pegi?: number | null
  unpublishedAt?: string
  updatedAt: string
}

/** Liste les versions publiées d'un jeu. */
export async function loadGameVersions(id: string): Promise<GameVersion[]> {
  const body = await fetchJson<{ versions?: GameVersion[] }>(
    `/api/games/${encodeURIComponent(id)}/versions`,
    { cache: 'no-store' },
  )
  return Array.isArray(body?.versions) ? body.versions : []
}

/** Fige la version dev courante en version publiée. */
export async function publishGame(id: string, pegi: number): Promise<PublishGameResult | null> {
  try {
    const response = await fetch(`/api/games/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ pegi }),
    })
    if (!response.ok) {
      let message = `Publishing failed (${response.status}).`
      try {
        const body = (await response.json()) as { error?: unknown }
        if (typeof body?.error === 'string' && body.error.trim()) message = body.error
      } catch {
        // Response without a JSON error body.
      }
      throw new Error(message)
    }
    return (await response.json()) as PublishGameResult
  } catch (error) {
    console.warn('[api] publication impossible', error)
    throw error
  }
}

/** État de publication courant d'un jeu. */
export async function loadGamePublication(id: string): Promise<GamePublication | null> {
  const body = await fetchJson<{ publication?: GamePublication | null }>(
    `/api/games/${encodeURIComponent(id)}/publication`,
    { headers: authHeaders(), cache: 'no-store' },
  )
  return body?.publication ?? null
}

/** Dépublie le jeu : il n'est plus jouable par les autres joueurs. */
export async function unpublishGame(id: string): Promise<GamePublication | null> {
  const body = await sendJson<{ publication?: GamePublication | null }>(
    `/api/games/${encodeURIComponent(id)}/unpublish`,
    {
      method: 'POST',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: '{}',
    },
    { refused: '[api] dépublication refusée', failed: '[api] dépublication impossible' },
  )
  return body?.publication ?? null
}

/** Crée un nouveau jeu adossé à une librairie de base. */
export async function createGame(input: {
  name: string
  baseLibrary?: string
}): Promise<GameMeta | null> {
  const body = await sendJson<{ game?: GameMeta }>(
    '/api/games',
    {
      method: 'POST',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify(input),
    },
    { refused: '[api] création du jeu refusée', failed: '[api] création du jeu impossible' },
  )
  return body?.game ?? null
}

export async function loadGame(id: string): Promise<GameMapResponse | null> {
  return fetchJson<GameMapResponse>(withGameVersion(`/api/games/${encodeURIComponent(id)}`), {
    headers: authHeaders(),
  })
}

export interface ScriptWorldManifest {
  id: string
  gamevars: VarRecord
  playervars: VarRecord
  script: string[]
  libraries: Array<{ name: string; as: string }>
}

export interface GameScriptProgram {
  root: string
  worlds: Record<string, ScriptWorldManifest>
}

/** Charge les scripts et variables du jeu et de ses librairies atteignables. */
export async function loadGameProgram(id: string): Promise<GameScriptProgram | null> {
  return fetchJson<GameScriptProgram>(withGameVersion(`/api/games/${encodeURIComponent(id)}/program`), {
    headers: authHeaders(),
  })
}

export interface CreateCharsetInput {
  id: string
  name: string
  frameWidth: number
  frameHeight: number
  /** Number of frames per animation (1 = static, 3 = normal). */
  animationFrames?: number
}

/** Crée un nouveau charset local avec une première couche vide. */
export async function createCharset(
  gameId: string,
  input: CreateCharsetInput,
): Promise<{ id: string; name: string; frameWidth: number; frameHeight: number } | null> {
  const body = await sendJson<{ charset?: { id: string; name: string; frameWidth: number; frameHeight: number } }>(
    `/api/games/${encodeURIComponent(gameId)}/charsets`,
    {
      method: 'POST',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify(input),
    },
    { refused: '[api] création du charset refusée', failed: '[api] création du charset impossible' },
  )
  return body?.charset ?? null
}

/** Supprime un charset et toutes ses couches. */
export async function deleteCharset(gameId: string, charsetId: string): Promise<boolean> {
  return sendOk(
    `/api/games/${encodeURIComponent(gameId)}/charsets/${encodeURIComponent(charsetId)}`,
    {
      method: 'DELETE',
      headers: authHeaders(),
    },
    { refused: '[api] suppression du charset refusée', failed: '[api] suppression du charset impossible' },
  )
}

/** Remplace la liste ordonnée des librairies importées par un jeu. */
export async function saveGameLibraries(
  id: string,
  libraries: Array<{ name: string; as: string }>,
): Promise<GameMeta | null> {
  const body = await sendJson<{ game?: GameMeta }>(
    `/api/games/${encodeURIComponent(id)}/libraries`,
    {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ libraries }),
    },
    { refused: '[api] sauvegarde des librairies refusée', failed: '[api] sauvegarde des librairies impossible' },
  )
  return body?.game ?? null
}

/** Supprime un jeu avec ses versions publiées et ses sauvegardes. */
export async function deleteGame(id: string): Promise<boolean> {
  return sendOk(
    `/api/games/${encodeURIComponent(id)}`,
    { method: 'DELETE', headers: authHeaders() },
    { refused: '[api] suppression de jeu refusée', failed: '[api] jeu impossible à supprimer' },
  )
}

/** Enregistre les réglages du jeu. null si l'API refuse ou ne répond pas. */
export async function saveGame(
  id: string,
  input: {
    name?: string
    description?: string
    author?: string
    language?: string
    visibility?: 'public' | 'private'
    mapChanges?: 'personal' | 'shared'
    defaultMap?: string
    customVars?: CustomVars
  },
): Promise<GameMeta | null> {
  const body = await sendJson<{ game?: GameMeta }>(
    `/api/games/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify(input),
    },
  )
  return body?.game ?? null
}

/** Charge une map précise du jeu, sans charger les autres. */
export async function loadMap(
  id: string,
  map: string,
): Promise<GameMapResponse | null> {
  return fetchJson<GameMapResponse>(
    withGameVersion(`/api/games/${encodeURIComponent(id)}/maps/${encodeURIComponent(map)}`),
    {
      headers: authHeaders(),
      cache: 'no-store',
    },
  )
}

/** Enregistre une map du jeu. null si l'API refuse ou ne répond pas. */
export async function saveMap(id: string, map: MapData): Promise<GameMapResponse | null> {
  // Le client propose strictement la version suivante ; le serveur refuse
  // toute écriture si sa version stockée n'est pas exactement `version - 1`.
  const body = JSON.stringify({ ...map, version: (map.version ?? 0) + 1 })
  return sendJson<GameMapResponse>(
    `/api/games/${encodeURIComponent(id)}/maps/${encodeURIComponent(map.id)}`,
    {
      method: 'PUT',
      headers: authHeaders({
        'content-type': 'application/json',
        'x-presence-client-id': presenceClientId(),
      }),
      body,
      // Laisse la requête aboutir si la page se ferme juste après une édition.
      // Limité aux petits corps : au-delà de 64 Ko, `keepalive` fait échouer fetch.
      keepalive: canKeepAlive(body),
    },
    { refused: '[api] publication refusée', failed: '[api] publication impossible' },
  )
}

/** Crée une carte vierge dans le jeu. */
export async function createMap(
  id: string,
  input: { name: string; size: { x: number; y: number } },
): Promise<GameMapResponse | null> {
  return sendJson<GameMapResponse>(
    `/api/games/${encodeURIComponent(id)}/maps`,
    {
      method: 'POST',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify(input),
    },
    { refused: '[api] création de carte refusée', failed: '[api] création de carte impossible' },
  )
}

/** Supprime une carte du jeu. */
export async function deleteMap(
  id: string,
  map: string,
): Promise<{ game: GameMeta } | null> {
  return sendJson<{ game: GameMeta }>(
    `/api/games/${encodeURIComponent(id)}/maps/${encodeURIComponent(map)}`,
    {
      method: 'DELETE',
      headers: authHeaders(),
    },
    { refused: '[api] suppression de carte refusée', failed: '[api] suppression de carte impossible' },
  )
}

/** Charge l'instance personnelle d'un joueur pour un jeu. */
export async function loadUserInstance(gameId: string): Promise<InstanceData | null> {
  const body = await fetchJson<InstanceData | null>(
    `/api/me/instances/${encodeURIComponent(gameId)}`,
    { headers: authHeaders(), cache: 'no-store' },
  )
  if (!body || typeof body !== 'object') return null
  return {
    ...body,
    gamevars: body.gamevars && typeof body.gamevars === 'object' ? body.gamevars : {},
    maps: body.maps && typeof body.maps === 'object' ? body.maps : {},
    npcs: body.npcs && typeof body.npcs === 'object' ? body.npcs : {},
    libraries: body.libraries && typeof body.libraries === 'object' ? body.libraries : {},
  }
}

/** Sauvegarde l'instance personnelle d'un joueur. */
export async function saveUserInstance(
  gameId: string,
  data: InstanceData,
  keepalive = false,
): Promise<boolean> {
  const body = JSON.stringify(data)
  return sendOk(
    `/api/me/instances/${encodeURIComponent(gameId)}`,
    {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body,
      keepalive: keepalive && canKeepAlive(body),
    },
    { refused: '[api] sauvegarde instance refusée', failed: '[api] sauvegarde instance impossible' },
  )
}

/** Charge les variables et visites du joueur pour un jeu. */
export async function loadUserGame(gameId: string): Promise<UserGameData | null> {
  const body = await fetchJson<UserGameData | null>(
    `/api/me/games/${encodeURIComponent(gameId)}`,
    { headers: authHeaders(), cache: 'no-store' },
  )
  if (!body || typeof body !== 'object') return null
  return {
    ...body,
    playervars: body.playervars && typeof body.playervars === 'object' ? body.playervars : {},
    visitedMaps: body.visitedMaps && typeof body.visitedMaps === 'object' ? body.visitedMaps : {},
    enteredGame: Boolean(body.enteredGame),
    inventory: Array.isArray(body.inventory) ? body.inventory : [],
  }
}

/** Sauvegarde les variables et visites du joueur pour un jeu. */
export async function saveUserGame(
  gameId: string,
  data: UserGameData,
  keepalive = false,
): Promise<boolean> {
  return sendOk(
    `/api/me/games/${encodeURIComponent(gameId)}`,
    {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify(data),
      keepalive,
    },
    { refused: '[api] sauvegarde joueur refusée', failed: '[api] sauvegarde joueur impossible' },
  )
}

/** Enregistre les données du script jeu (game.json). */
export async function saveGameScript(
  id: string,
  input: { script: string[]; gamevars: VarRecord; playervars: VarRecord },
): Promise<GameMeta | null> {
  const payload = JSON.stringify(input)
  const body = await sendJson<{ game?: GameMeta }>(
    `/api/games/${encodeURIComponent(id)}/script`,
    {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: payload,
      // Let a save started by pagehide finish after the page closes.
      keepalive: canKeepAlive(payload),
    },
    {
      refused: '[api] sauvegarde du script jeu refusée',
      failed: '[api] sauvegarde du script jeu impossible',
    },
  )
  return body?.game ?? null
}

/** Stores an invalid editor source as a draft without changing the live script. */
export async function saveGameScriptDraft(
  id: string,
  draft: string[],
): Promise<GameMeta | null> {
  const payload = JSON.stringify({ draft })
  const body = await sendJson<{ game?: GameMeta }>(
    `/api/games/${encodeURIComponent(id)}/script`,
    {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: payload,
      keepalive: canKeepAlive(payload),
    },
    {
      refused: '[api] sauvegarde du brouillon de script refusée',
      failed: '[api] sauvegarde du brouillon de script impossible',
    },
  )
  return body?.game ?? null
}

/** Charge les fiches PNJ du jeu ; null si l'API refuse ou ne répond pas. */
export async function loadNpcs(id: string): Promise<NpcFile | null> {
  return fetchJson<NpcFile>(withGameVersion(`/api/games/${encodeURIComponent(id)}/npcs`), {
    headers: authHeaders(),
    cache: 'no-store',
  })
}

/** Enregistre une fiche PNJ dans `npcs/<id>.json`. */
export async function saveNpc(id: string, npc: Npc): Promise<Npc | null> {
  const body = JSON.stringify(npc)
  const data = await sendJson<{ npc: Npc }>(
    `/api/games/${encodeURIComponent(id)}/npcs/${encodeURIComponent(npc.id)}`,
    {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body,
      keepalive: canKeepAlive(body),
    },
    { refused: '[api] PNJ refusés', failed: '[api] PNJ impossibles à enregistrer' },
  )
  return data?.npc ?? null
}

/** Supprime une fiche PNJ (`npcs/<id>.json`). */
export async function deleteNpc(id: string, npcId: string): Promise<boolean> {
  return sendOk(
    `/api/games/${encodeURIComponent(id)}/npcs/${encodeURIComponent(npcId)}`,
    { method: 'DELETE', headers: authHeaders() },
    { refused: '[api] suppression du PNJ refusée', failed: '[api] PNJ impossible à supprimer' },
  )
}

/** Charge le catalogue d'objets du jeu ; null si l'API refuse. */
export async function loadItems(id: string): Promise<ItemFile | null> {
  const file = await fetchJson<ItemFile>(withGameVersion(`/api/games/${encodeURIComponent(id)}/items`), {
    headers: authHeaders(),
    cache: 'no-store',
  })
  return file && file.format === 'codefun-items@1' && Array.isArray(file.items) ? file : null
}

/** Enregistre un objet dans `items/<id>.json`. */
export async function saveItem(id: string, item: ItemDef): Promise<ItemDef | null> {
  const body = JSON.stringify(item)
  const data = await sendJson<{ item: ItemDef }>(
    `/api/games/${encodeURIComponent(id)}/items/${encodeURIComponent(item.id)}`,
    {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body,
      keepalive: canKeepAlive(body),
    },
    { refused: '[api] objets refusés', failed: '[api] objets impossibles à enregistrer' },
  )
  return data?.item ?? null
}

/** Supprime un objet (`items/<id>.json`). */
export async function deleteItem(id: string, itemId: string): Promise<boolean> {
  return sendOk(
    `/api/games/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}`,
    { method: 'DELETE', headers: authHeaders() },
    { refused: '[api] suppression de l’objet refusée', failed: '[api] objet impossible à supprimer' },
  )
}

export type GameAudioKind = 'music' | 'sound'

export type GameAudioSource =
  | { type: 'file'; file: string }
  | { type: 'midi'; file: string }
  | { type: 'zzfx'; params: number[] }
  | { type: 'zzfx-sequence'; parts: number[][] }

export interface GameAudioAsset {
  format: 'codefun-audio@1'
  id: string
  name: string
  kind: GameAudioKind
  source: GameAudioSource
  volume: number
  loop: boolean
  license: string
  /** Catégorie choisie dans le schéma du jeu. */
  category?: string
  /** Tags choisis dans le schéma du jeu. */
  tags?: string[]
  /** Custom data statique lisible par les scripts. */
  custom?: Record<string, unknown>
}

export interface GameAudioResponse {
  audio: GameAudioAsset[]
}

/** Liste les assets audio du jeu stockés sur le serveur. */
export async function loadGameAudio(id: string): Promise<GameAudioAsset[] | null> {
  const data = await fetchJson<GameAudioResponse>(
    withGameVersion(`/api/games/${encodeURIComponent(id)}/audio`),
    { headers: authHeaders() },
  )
  return data && Array.isArray(data.audio) ? data.audio : null
}

export function gameAudioUrl(gameId: string, asset: GameAudioAsset): string {
  return withGameVersion(`/api/games/${encodeURIComponent(gameId)}/audio/${asset.kind}/${encodeURIComponent(asset.id)}`)
}

/** Crée ou met à jour un asset audio zzfx du jeu. */
export async function saveGameAudio(
  gameId: string,
  meta: GameAudioAsset,
): Promise<GameAudioAsset | null> {
  const result = await sendJson<{ audio: GameAudioAsset }>(
    `/api/games/${encodeURIComponent(gameId)}/audio/${meta.kind}/${encodeURIComponent(meta.id)}`,
    {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ meta }),
    },
  )
  return result?.audio ?? null
}

/** Téléverse un fichier audio et crée son asset dans le jeu. */
export async function uploadGameAudio(
  gameId: string,
  kind: GameAudioKind,
  assetId: string,
  input: {
    name: string
    extension: string
    data: ArrayBuffer
    mime?: string
    loop?: boolean
    license?: string
  },
): Promise<GameAudioAsset | null> {
  const params = new URLSearchParams({
    name: input.name,
    ext: input.extension,
    loop: input.loop ? '1' : '0',
    license: input.license ?? 'Uploaded',
  })
  const result = await sendJson<{ audio: GameAudioAsset }>(
    `/api/games/${encodeURIComponent(gameId)}/audio/${kind}/${encodeURIComponent(assetId)}/file?${params}`,
    {
      method: 'POST',
      headers: authHeaders({ 'content-type': input.mime || 'application/octet-stream' }),
      body: input.data,
    },
    { refused: '[api] upload audio refusé', failed: '[api] upload audio impossible' },
  )
  return result?.audio ?? null
}

/** Supprime un asset audio zzfx du jeu. */
export async function deleteGameAudio(
  gameId: string,
  kind: GameAudioKind,
  assetId: string,
): Promise<boolean> {
  return sendOk(
    `/api/games/${encodeURIComponent(gameId)}/audio/${kind}/${encodeURIComponent(assetId)}`,
    {
      method: 'DELETE',
      headers: authHeaders(),
    },
  )
}

export interface GameEffectAsset {
  format: 'codefun-effect@1'
  id: string
  name: string
  /** `image` = planche PNG animée ; `js` = effet scripté ; `filter` = preset de filtre global. */
  kind: 'image' | 'js' | 'filter'
  duration: number
  /** Identifiant de l'effet JS intégré servant de modèle (kind = js). */
  preset?: string
  /** Valeurs des paramètres déclarés par le template JS. */
  params?: Record<string, unknown>
  frames?: number
  fps?: number
  loop?: boolean
  frameWidth?: number
  frameHeight?: number
  /** Asset audio joué au lancement ; absent = silencieux. */
  sound?: string
  /** Secousse caméra au lancement (réutilise le yaw de F7/F8). */
  cameraShake?: {
    duration?: number
    amplitude?: number
    frequency?: number
  }
  /** Ordered operations of a filter preset. */
  ops?: FilterOp[]
  /** Optional preview reference used by the editor and effect list. */
  preview?: FilterPreviewRef
  /** Image effect: image asset referenced instead of a copied PNG. */
  sourceAsset?: string
  /** Selected variant row of the referenced image asset. */
  sourceVariant?: number
  /** Number of variant rows in the referenced image asset. */
  sourceVariants?: number
}

export interface GameEffectsResponse {
  effects: GameEffectAsset[]
}

/** Liste les effets plein écran du jeu. */
export async function loadGameEffects(id: string): Promise<GameEffectAsset[] | null> {
  const data = await fetchJson<GameEffectsResponse>(
    withGameVersion(`/api/games/${encodeURIComponent(id)}/effects`),
    { headers: authHeaders() },
  )
  return data && Array.isArray(data.effects) ? data.effects : null
}

/** Supprime un effet du jeu (`effects/<id>.json` et son PNG éventuel). */
export async function deleteGameEffect(gameId: string, id: string): Promise<boolean> {
  return sendOk(
    `/api/games/${encodeURIComponent(gameId)}/effects/${encodeURIComponent(id)}`,
    { method: 'DELETE', headers: authHeaders() },
    { refused: '[api] suppression d’effet refusée', failed: '[api] effet impossible à supprimer' },
  )
}

export function gameEffectUrl(gameId: string, id: string): string {
  return withGameVersion(`/api/games/${encodeURIComponent(gameId)}/assets/effects/${encodeURIComponent(id)}.png`)
}

export function gameImageAssetUrl(gameId: string, id: string): string {
  return withGameVersion(`/api/games/${encodeURIComponent(gameId)}/assets/tiles/${encodeURIComponent(id)}.png`)
}

/** Crée un effet image du jeu (PNG en data URL + métadonnées). */
export async function saveGameEffect(
  gameId: string,
  meta: GameEffectAsset,
  pngDataUrl?: string,
): Promise<GameEffectAsset | null> {
  const result = await sendJson<{ effect: GameEffectAsset }>(
    `/api/games/${encodeURIComponent(gameId)}/effects`,
    {
      method: 'POST',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ meta, ...(pngDataUrl ? { png: pngDataUrl } : {}) }),
    },
    { refused: '[api] création d’effet refusée', failed: '[api] création d’effet impossible' },
  )
  return result?.effect ?? null
}

/** Liste les assets du jeu stockés sur le serveur. */
export async function loadGameAssets(id: string): Promise<GameAsset[] | null> {
  const data = await fetchJson<GameAssetsResponse>(
    withGameVersion(`/api/games/${encodeURIComponent(id)}/assets`),
    { headers: authHeaders() },
  )
  return data && Array.isArray(data.assets) ? data.assets : null
}

/** Loads the complete image catalog for the game, metadata only. */
export async function loadGameAssetCatalog(id: string): Promise<CodefunTileMeta[] | null> {
  const data = await fetchJson<GameAssetCatalogResponse>(
    withGameVersion(`/api/games/${encodeURIComponent(id)}/assets/catalog`),
    { headers: authHeaders() },
  )
  if (!data || !Array.isArray(data.assets)) return null
  return data.assets.map((meta) => {
    const id = meta && typeof meta.id === 'string' ? meta.id : ''
    if (!isTileMeta(meta, id)) {
      throw new Error(`Invalid asset metadata in catalog: ${id || '(no id)'}`)
    }
    return normalizeTileMeta(meta)
  })
}

/**
 * Écrit un asset du jeu : le PNG (data URL) et ses métadonnées dans un
 * fichier `.json` à côté. Les deux fichiers sont écrits par le serveur.
 */
export async function saveGameAsset(
  gameId: string,
  meta: CodefunTileMeta,
  png: string,
): Promise<GameAsset | null> {
  const result = await sendJson<{ asset: GameAsset }>(
    `/api/games/${encodeURIComponent(gameId)}/assets/tiles/${encodeURIComponent(meta.id)}`,
    {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ meta: serializeTileMeta(meta), png }),
    },
    {
      refused: '[api] enregistrement de l’asset refusé',
      failed: '[api] enregistrement de l’asset impossible',
    },
  )
  return result?.asset ?? null
}

/** Supprime un asset créé dans le jeu (les assets partagés sont refusés). */
export async function deleteGameAsset(gameId: string, assetId: string): Promise<boolean> {
  return sendOk(
    `/api/games/${encodeURIComponent(gameId)}/assets/tiles/${encodeURIComponent(assetId)}`,
    {
      method: 'DELETE',
      headers: authHeaders(),
    },
  )
}


export interface SavePlayer {
  playervars: VarRecord
}

export interface SaveView {
  id: string
  game: string
  owner: string
  players: Record<string, SavePlayer>
  revision: number
  instanceRevision: number
  shared: {
    gamevars: VarRecord
    libraries?: Record<string, VarRecord>
    maps: Record<string, InstanceMapData>
    npcs?: Record<string, VarRecord>
  }
  playerId: string
  player: SavePlayer | null
}

export interface SaveListItem {
  id: string
  game: string
  owner: string
  players: string[]
  createdAt: string
  updatedAt: string
}

export interface HealthInfo {
  ok: boolean
  games?: number
  startedAt?: string
}

export async function loadHealth(): Promise<HealthInfo | null> {
  return fetchJson<HealthInfo>('/api/health', { cache: 'no-store' })
}

export async function loadSaves(): Promise<SaveListItem[]> {
  const body = await fetchJson<{ saves?: SaveListItem[] }>('/api/saves', {
    headers: authHeaders(),
    cache: 'no-store',
  })
  return body && Array.isArray(body.saves) ? body.saves : []
}

export interface AdminUser {
  uid: string
  name: string
  role: string
  createdAt?: string
  lastSeenAt?: string
  lastGame?: string
}

export async function loadAdminUsers(): Promise<AdminUser[] | null> {
  const body = await fetchJson<{ users?: AdminUser[] }>('/api/admin/users', {
    headers: authHeaders(),
    cache: 'no-store',
  })
  return body && Array.isArray(body.users) ? body.users : null
}

export async function setAdminUserRole(
  uid: string,
  role: 'player' | 'admin',
): Promise<AdminUser | null> {
  const body = await sendJson<{ user?: AdminUser }>(
    `/api/admin/users/${encodeURIComponent(uid)}`,
    {
      method: 'PATCH',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ role }),
    },
    { refused: '[api] admin role change refused', failed: '[api] admin role change failed' },
  )
  return body?.user ?? null
}

export async function deleteAdminUser(uid: string): Promise<boolean> {
  return sendOk(
    `/api/admin/users/${encodeURIComponent(uid)}`,
    { method: 'DELETE', headers: authHeaders() },
    { refused: '[api] admin user deletion refused', failed: '[api] admin user deletion failed' },
  )
}

export async function deleteSave(id: string): Promise<boolean> {
  return sendOk(
    `/api/saves/${encodeURIComponent(id)}`,
    { method: 'DELETE', headers: authHeaders() },
    { refused: '[api] suppression de sauvegarde refusée', failed: '[api] sauvegarde impossible à supprimer' },
  )
}

export async function createSave(game: string): Promise<SaveView | null> {
  const body = await fetchJson<{ save?: SaveView }>('/api/saves', {
    method: 'POST',
    headers: authHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify({ game }),
  })
  return body?.save ?? null
}

export async function loadSave(id: string): Promise<SaveView | null> {
  const body = await fetchJson<{ save?: SaveView }>(`/api/saves/${encodeURIComponent(id)}`, {
    headers: authHeaders(),
    cache: 'no-store',
  })
  return body?.save ?? null
}

export async function writeSave(
  id: string,
  input: { shared: SaveView['shared']; player: SavePlayer },
  keepalive = false,
): Promise<boolean> {
  const body = JSON.stringify(input)
  return sendOk(
    `/api/saves/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body,
      keepalive: keepalive && canKeepAlive(body),
    },
    { refused: '[api] sauvegarde de partie refusée' },
  )
}

async function patchSaveSection(path: string, body: unknown, keepalive = false): Promise<boolean> {
  const raw = JSON.stringify(body)
  return sendOk(
    path,
    {
      method: 'PATCH',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: raw,
      keepalive: keepalive && canKeepAlive(raw),
    },
    { refused: '[api] sauvegarde de partie refusée' },
  )
}

export function patchSavePlayer(id: string, playervars: VarRecord, keepalive = false): Promise<boolean> {
  return patchSaveSection(
    `/api/saves/${encodeURIComponent(id)}/player`,
    { playervars },
    keepalive,
  )
}

export interface InstancePatchResponse {
  revision: number
  batchId: string
  patch: InstancePatch
}

/** Applique un batch autoritaire à l'instance partagée. */
export async function patchInstance(
  id: string,
  batchId: string,
  patch: InstancePatch,
  keepalive = false,
): Promise<InstancePatchResponse | null> {
  const body = JSON.stringify({ batchId, patch })
  return sendJson<InstancePatchResponse>(
    `/api/saves/${encodeURIComponent(id)}/instance`,
    {
      method: 'PATCH',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body,
      keepalive: keepalive && canKeepAlive(body),
    },
    { refused: '[api] modification d’instance refusée' },
  )
}


export function mapThumbnailUrl(gameId: string, mapId: string): string {
  return withGameVersion(`/api/games/${encodeURIComponent(gameId)}/maps/${encodeURIComponent(mapId)}/thumbnail`)
}

export async function saveMapThumbnail(
  gameId: string,
  mapId: string,
  png: string,
): Promise<boolean> {
  return sendOk(
    mapThumbnailUrl(gameId, mapId),
    {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ png }),
    },
  )
}
