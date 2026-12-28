import { ref } from 'vue'

export interface SaveIdent {
  gameId: string
  playerId: string
  saveNumber: number
  saveId: string
}

export const IDE_LIST_SCREENS = [
  'maps',
  'characters',
  'mobs',
  'items',
  'images',
  'music',
  'effects',
  'playground',
  'admin',
] as const

/** Query parameters reserved for list filter state. */
export const QUERY_FILTER_PREFIX = 'filter.'

export type IdeListScreen = (typeof IDE_LIST_SCREENS)[number]

export type MapDocumentView = 'design' | 'code' | 'test'

/** The IDE is now a single tab workspace. */
export type IdeRoute =
  | { screen: 'workspace' }
  | { screen: 'list'; list: IdeListScreen }
  | { screen: 'character'; list: 'characters' | 'mobs'; id: string }
  | { screen: 'item'; itemId: string }
  | { screen: 'sound'; assetId: string }
  | { screen: 'characterLayer'; setId: string; folder: string; file: string }
  | { screen: 'map'; mapId: string; view?: MapDocumentView }
  | { screen: 'image'; assetId: string }
  | { screen: 'effect'; effectId: string }

export type MenuScreen = 'welcome' | 'play' | 'code'

export type AppRoute =
  | { kind: 'menu'; screen: MenuScreen }
  | { kind: 'deltastore' }
  | { kind: 'game'; ident: SaveIdent; ide: IdeRoute | null; version?: number }

export const currentRoute = ref<AppRoute>({ kind: 'menu', screen: 'welcome' })

const SAVE_ID = /^g(\d+)_p(\d+)_g(\d+)$/
const GAME_SEGMENT = /^g(\d+)$/
const PLAYER_SEGMENT = /^p(\d+)$/
const SAVE_SEGMENT = /^s(\d+)$/
const SHORT_SEGMENT = /^\d+$/

export function parseSaveId(id: string): SaveIdent | null {
  const match = SAVE_ID.exec(id)
  if (!match || !match[1] || !match[2] || !match[3]) return null
  return {
    gameId: `g${match[1]}`,
    playerId: `p${match[2]}`,
    saveNumber: Number(match[3]),
    saveId: id,
  }
}

export function saveBasePath(ident: SaveIdent): string {
  const game = ident.gameId.replace(/^g/, '')
  const player = ident.playerId.replace(/^p/, '')
  return `/g${game}/p${player}/s${ident.saveNumber}`
}

function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function buildIdePath(ide: IdeRoute): string {
  switch (ide.screen) {
    case 'workspace':
      return '/code'
    case 'list':
      return `/code/${ide.list}`
    case 'character':
      return `/code/${ide.list}/${encodeURIComponent(ide.id)}`
    case 'item':
      return `/code/items/${encodeURIComponent(ide.itemId)}`
    case 'sound':
      return `/code/music/${encodeURIComponent(ide.assetId)}`
    case 'characterLayer':
      return `/code/images/charset/${encodeURIComponent(ide.setId)}/${encodeURIComponent(ide.folder)}/${encodeURIComponent(ide.file)}`
    case 'map':
      return `/code/maps/${encodeURIComponent(ide.mapId)}`
    case 'image':
      return `/code/images/${encodeURIComponent(ide.assetId)}`
    case 'effect':
      return `/code/effects/${encodeURIComponent(ide.effectId)}`
  }
}

export function buildAppUrl(route: AppRoute): string {
  if (route.kind === 'menu') return route.screen === 'welcome' ? '/' : `/${route.screen}`
  if (route.kind === 'deltastore') return '/deltastore'
  const base = saveBasePath(route.ident)
  const path = route.ide ? `${base}${buildIdePath(route.ide)}` : base
  const params = new URLSearchParams()
  if (route.version && route.version > 0) params.set('version', String(route.version))
  if (route.ide?.screen === 'map') params.set('view', route.ide.view ?? 'design')
  const search = params.toString()
  return search ? `${path}?${search}` : path
}

function parseIdeRoute(rest: string[]): IdeRoute | null {
  if (rest.length === 0) return { screen: 'workspace' }
  const [first, second] = rest
  if (!first) return null
  if (first === 'characters' || first === 'mobs') {
    if (rest.length === 1) return { screen: 'list', list: first }
    if (rest.length === 2 && second) return { screen: 'character', list: first, id: second }
    return null
  }
  if (first === 'items') {
    if (rest.length === 1) return { screen: 'list', list: 'items' }
    if (rest.length === 2 && second) return { screen: 'item', itemId: second }
    return null
  }
  if (first === 'music') {
    if (rest.length === 1) return { screen: 'list', list: 'music' }
    if (rest.length === 2 && second) return { screen: 'sound', assetId: second }
    return null
  }
  if (first === 'maps') {
    if (rest.length === 1) return { screen: 'list', list: 'maps' }
    if (rest.length === 2 && second) return { screen: 'map', mapId: second }
    return null
  }
  if (first === 'effects') {
    if (rest.length === 1) return { screen: 'list', list: 'effects' }
    if (rest.length === 2 && second) return { screen: 'effect', effectId: second }
    return null
  }
  if (first === 'images') {
    if (rest.length === 1) return { screen: 'list', list: 'images' }
    if (rest.length === 2 && second) return { screen: 'image', assetId: second }
    if (rest.length === 5 && second === 'charset' && rest[2] && rest[3] && rest[4]) {
      return {
        screen: 'characterLayer',
        setId: rest[2],
        folder: rest[3],
        file: rest[4],
      }
    }
    return null
  }
  if (rest.length === 1 && IDE_LIST_SCREENS.includes(first as IdeListScreen)) {
    return { screen: 'list', list: first as IdeListScreen }
  }
  return null
}

function isMapDocumentView(value: string | null): value is MapDocumentView {
  return value === 'design' || value === 'code' || value === 'test'
}

/** Filter query parameters belong to the list page that owns their namespace. */
function filterNamespaceFor(ide: IdeRoute | null): string | null {
  if (ide?.screen === 'character') return ide.list
  if (ide?.screen !== 'list' || ide.list === 'playground') return null
  return ide.list
}

function idePageKey(ide: IdeRoute | null): string {
  if (!ide) return 'game'
  switch (ide.screen) {
    case 'workspace':
      return 'workspace'
    case 'list':
      return `list:${ide.list}`
    case 'character':
      return `list:${ide.list}`
    case 'item':
      return 'item'
    case 'sound':
      return 'sound'
    case 'characterLayer':
      return 'characterLayer'
    case 'map':
      return 'map'
    case 'image':
      return 'image'
    case 'effect':
      return 'effect'
  }
}

function pageKeyForRoute(route: AppRoute): string {
  return route.kind === 'game' ? idePageKey(route.ide) : route.kind
}

function withPageFilters(
  url: string,
  ide: IdeRoute | null,
  search: string,
  preserveFilters: boolean,
): string {
  if (!preserveFilters) return url
  const namespace = filterNamespaceFor(ide)
  if (!namespace) return url
  const source = new URLSearchParams(search)
  const prefix = `${QUERY_FILTER_PREFIX}${namespace}.`
  const target = new URL(url, 'http://codefun.local')
  for (const [key, value] of source) {
    if (!key.startsWith(prefix) || target.searchParams.has(key)) continue
    target.searchParams.append(key, value)
  }
  return `${target.pathname}${target.search}${target.hash}`
}

function parseLocation(pathname: string, search = ''): { route: AppRoute; canonicalUrl: string | null } {
  const parts = pathname.split('/').filter(Boolean).map(decodeSegment)
  const params = new URLSearchParams(search)
  const rawVersion = params.get('version')
  const version = rawVersion && /^\d+$/.test(rawVersion) && Number(rawVersion) > 0
    ? Number(rawVersion)
    : undefined
  if (parts.length === 1 && parts[0] === 'deltastore') {
    return { route: { kind: 'deltastore' }, canonicalUrl: null }
  }
  if (parts.length === 1 && (parts[0] === 'play' || parts[0] === 'code')) {
    return {
      route: { kind: 'menu', screen: parts[0] },
      canonicalUrl: null,
    }
  }
  if (parts.length < 3) return { route: { kind: 'menu', screen: 'welcome' }, canonicalUrl: null }

  let ident: SaveIdent | null = null
  if (GAME_SEGMENT.test(parts[0]!) && PLAYER_SEGMENT.test(parts[1]!) && SAVE_SEGMENT.test(parts[2]!)) {
    const game = GAME_SEGMENT.exec(parts[0]!)?.[1]
    const player = PLAYER_SEGMENT.exec(parts[1]!)?.[1]
    const save = SAVE_SEGMENT.exec(parts[2]!)?.[1]
    if (game && player && save) {
      ident = {
        gameId: `g${game}`,
        playerId: `p${player}`,
        saveNumber: Number(save),
        saveId: `g${game}_p${player}_g${save}`,
      }
    }
  } else if (parts.slice(0, 3).every((part) => SHORT_SEGMENT.test(part))) {
    const [game, player, save] = parts
    if (game && player && save) {
      ident = {
        gameId: `g${Number(game)}`,
        playerId: `p${Number(player)}`,
        saveNumber: Number(save),
        saveId: `g${Number(game)}_p${Number(player)}_g${Number(save)}`,
      }
    }
  }

  if (!ident) return { route: { kind: 'menu', screen: 'welcome' }, canonicalUrl: null }

  const remainder = parts.slice(3)
  let ide: IdeRoute | null = null
  if (remainder.length > 0) {
    if (remainder[0] !== 'code') return { route: { kind: 'menu', screen: 'welcome' }, canonicalUrl: null }
    const parsed = parseIdeRoute(remainder.slice(1))
    if (!parsed) return { route: { kind: 'menu', screen: 'welcome' }, canonicalUrl: null }
    const rawView = params.get('view')
    ide = parsed.screen === 'map'
      ? { ...parsed, view: isMapDocumentView(rawView) ? rawView : 'design' }
      : parsed
  }

  const route: AppRoute = { kind: 'game', ident, ide, ...(version === undefined ? {} : { version }) }
  const canonicalUrl = withPageFilters(buildAppUrl(route), route.ide, search, true)
  const currentUrl = `${pathname}${search}`
  return {
    route,
    canonicalUrl: canonicalUrl !== currentUrl ? canonicalUrl : null,
  }
}

function syncFromLocation(): void {
  const parsed = parseLocation(window.location.pathname, window.location.search)
  if (parsed.canonicalUrl) {
    const target = `${parsed.canonicalUrl}${window.location.hash}`
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (target !== current) {
      window.history.replaceState(
        window.history.state,
        '',
        target,
      )
    }
  }
  currentRoute.value = parsed.route
}

let initialized = false

export function initRouter(): void {
  if (initialized) return
  initialized = true
  syncFromLocation()
  window.addEventListener('popstate', syncFromLocation)
}

export function navigate(route: AppRoute, options: { replace?: boolean } = {}): void {
  const target = buildAppUrl(route)
  const url =
    route.kind === 'game'
      ? withPageFilters(
        target,
        route.ide,
        window.location.search,
        pageKeyForRoute(route) === pageKeyForRoute(currentRoute.value),
      )
      : target
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
  if (url !== current) {
    if (options.replace) window.history.replaceState(window.history.state, '', url)
    else window.history.pushState(window.history.state, '', url)
  }
  currentRoute.value = route
}

export function ideViewKey(route: IdeRoute): string {
  switch (route.screen) {
    case 'workspace':
      return 'workspace'
    case 'list':
      return `list:${route.list}`
    case 'character':
      return `character:${route.list}:${route.id}`
    case 'item':
      return `item:${route.itemId}`
    case 'sound':
      return `sound:${route.assetId}`
    case 'characterLayer':
      return `characterLayer:${route.setId}:${route.folder}:${route.file}`
    case 'map':
      return `map:${route.mapId}:${route.view ?? 'design'}`
    case 'image':
      return `image:${route.assetId}`
    case 'effect':
      return `effect:${route.effectId}`
  }
}
