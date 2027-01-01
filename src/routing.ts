import { computed } from 'vue'
import {
  createMemoryHistory,
  createRouter,
  createWebHistory,
  type RouteLocationNormalized,
  type RouteLocationNormalizedLoaded,
  type RouteLocationRaw,
  type RouteRecordRaw,
} from 'vue-router'

export interface SaveIdent {
  gameId: string
  partyNumber: number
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

/** A single canonical URL describes the open IDE document. */
export type IdeRoute =
  | { screen: 'gameScript' }
  | { screen: 'libraryScript'; libraryId: string; mapId?: string }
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

const SAVE_ID = /^g(\d+)_p(\d+)$/
const MAP_VIEWS: readonly MapDocumentView[] = ['design', 'code', 'test']

export function parseSaveId(id: string): SaveIdent | null {
  const match = SAVE_ID.exec(id)
  if (!match || !match[1] || !match[2]) return null
  return {
    gameId: `g${match[1]}`,
    partyNumber: Number(match[2]),
    saveId: id,
  }
}

export function saveBasePath(ident: SaveIdent): string {
  return `/${ident.gameId}/p${ident.partyNumber}`
}

function isMapDocumentView(value: unknown): value is MapDocumentView {
  return typeof value === 'string' && MAP_VIEWS.includes(value as MapDocumentView)
}

export function buildIdePath(ide: IdeRoute): string {
  switch (ide.screen) {
    case 'gameScript':
      return '/code'
    case 'libraryScript':
      return ide.mapId
        ? `/code/libraries/${encodeURIComponent(ide.libraryId)}/maps/${encodeURIComponent(ide.mapId)}`
        : `/code/libraries/${encodeURIComponent(ide.libraryId)}`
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

interface AppRouteLocation {
  path: string
  query: Record<string, string | string[]>
}

function appRouteLocation(route: AppRoute): AppRouteLocation {
  if (route.kind === 'menu') {
    if (route.screen === 'welcome') return { path: '/', query: {} }
    return { path: `/${route.screen}`, query: {} }
  }
  if (route.kind === 'deltastore') return { path: '/deltastore', query: {} }
  const path = route.ide
    ? `${saveBasePath(route.ident)}${buildIdePath(route.ide)}`
    : saveBasePath(route.ident)
  const query: Record<string, string> = {}
  if (route.version && route.version > 0) query.version = String(route.version)
  if (route.ide?.screen === 'map') query.view = route.ide.view ?? 'design'
  return { path, query }
}

export function buildAppUrl(route: AppRoute): string {
  const location = appRouteLocation(route)
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(location.query)) {
    if (Array.isArray(value)) value.forEach((item) => params.append(key, item))
    else params.set(key, value)
  }
  const search = params.toString()
  return search ? `${location.path}?${search}` : location.path
}

function routeParam(route: RouteLocationNormalizedLoaded, key: string): string {
  const value = route.params[key]
  if (Array.isArray(value)) return value[0] ?? ''
  return typeof value === 'string' ? value : ''
}

function queryValue(route: RouteLocationNormalizedLoaded, key: string): string | undefined {
  const value = route.query[key]
  if (Array.isArray(value)) return value[0] ?? undefined
  return typeof value === 'string' ? value : undefined
}

function versionFromQuery(route: RouteLocationNormalizedLoaded): number | undefined {
  const raw = queryValue(route, 'version')
  if (!raw || !/^\d+$/.test(raw)) return undefined
  const version = Number(raw)
  return version > 0 ? version : undefined
}

function identFromRoute(route: RouteLocationNormalizedLoaded): SaveIdent | null {
  const game = routeParam(route, 'game').replace(/^g/, '')
  const party = routeParam(route, 'party').replace(/^p/, '')
  return parseSaveId(`g${game}_p${party}`)
}

function ideRouteFromVueRoute(route: RouteLocationNormalizedLoaded): IdeRoute | null {
  const name = typeof route.name === 'string' ? route.name : ''
  const id = (key: string): string => routeParam(route, key)
  switch (name) {
    case 'game-script':
      return { screen: 'gameScript' }
    case 'game-library-script':
      return { screen: 'libraryScript', libraryId: id('libraryId') }
    case 'game-library-map-script':
      return { screen: 'libraryScript', libraryId: id('libraryId'), mapId: id('mapId') }
    case 'game-maps-list':
      return { screen: 'list', list: 'maps' }
    case 'game-map': {
      const rawView = queryValue(route, 'view')
      return {
        screen: 'map',
        mapId: id('mapId'),
        view: isMapDocumentView(rawView) ? rawView : 'design',
      }
    }
    case 'game-characters-list':
      return { screen: 'list', list: 'characters' }
    case 'game-character':
      return { screen: 'character', list: 'characters', id: id('id') }
    case 'game-mobs-list':
      return { screen: 'list', list: 'mobs' }
    case 'game-mob':
      return { screen: 'character', list: 'mobs', id: id('id') }
    case 'game-items-list':
      return { screen: 'list', list: 'items' }
    case 'game-item':
      return { screen: 'item', itemId: id('itemId') }
    case 'game-music-list':
      return { screen: 'list', list: 'music' }
    case 'game-sound':
      return { screen: 'sound', assetId: id('assetId') }
    case 'game-images-list':
      return { screen: 'list', list: 'images' }
    case 'game-character-layer':
      return {
        screen: 'characterLayer',
        setId: id('setId'),
        folder: id('folder'),
        file: id('file'),
      }
    case 'game-image':
      return { screen: 'image', assetId: id('assetId') }
    case 'game-effects-list':
      return { screen: 'list', list: 'effects' }
    case 'game-effect':
      return { screen: 'effect', effectId: id('effectId') }
    case 'game-playground-list':
      return { screen: 'list', list: 'playground' }
    case 'game-admin-list':
      return { screen: 'list', list: 'admin' }
    default:
      return null
  }
}

export function appRouteFromVueRoute(route: RouteLocationNormalized): AppRoute {
  const name = typeof route.name === 'string' ? route.name : ''
  if (name === 'menu-welcome') return { kind: 'menu', screen: 'welcome' }
  if (name === 'menu-play') return { kind: 'menu', screen: 'play' }
  if (name === 'menu-code') return { kind: 'menu', screen: 'code' }
  if (name === 'deltastore') return { kind: 'deltastore' }
  if (name.startsWith('game-')) {
    const ident = identFromRoute(route)
    if (ident) {
      const version = versionFromQuery(route)
      return {
        kind: 'game',
        ident,
        ide: ideRouteFromVueRoute(route),
        ...(version === undefined ? {} : { version }),
      }
    }
  }
  return { kind: 'menu', screen: 'welcome' }
}

const GameMenu = () => import('@/components/GameMenu.vue')
const GameScreen = () => import('@/components/GameScreen.vue')
const DeltaStoreTest = () => import('@/deltastore/DeltaStoreTest.vue')

function gameScreenProps(route: RouteLocationNormalizedLoaded) {
  const ident = identFromRoute(route)
  const version = versionFromQuery(route)
  return {
    saveId: ident?.saveId,
    gameId: ident?.gameId,
    version,
  }
}

const GAME = '/:game(g\\d+)/:party(p\\d+)'
const CODE = `${GAME}/code`

export const appRoutes: RouteRecordRaw[] = [
  { path: '/', name: 'menu-welcome', component: GameMenu },
  { path: '/play', name: 'menu-play', component: GameMenu },
  { path: '/code', name: 'menu-code', component: GameMenu },
  { path: '/deltastore', name: 'deltastore', component: DeltaStoreTest },
  { path: GAME, name: 'game-play', component: GameScreen, props: gameScreenProps },
  { path: CODE, name: 'game-script', component: GameScreen, props: gameScreenProps },
  {
    path: `${CODE}/libraries/:libraryId`,
    name: 'game-library-script',
    component: GameScreen,
    props: gameScreenProps,
  },
  {
    path: `${CODE}/libraries/:libraryId/maps/:mapId`,
    name: 'game-library-map-script',
    component: GameScreen,
    props: gameScreenProps,
  },
  { path: `${CODE}/maps`, name: 'game-maps-list', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/maps/:mapId`, name: 'game-map', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/characters`, name: 'game-characters-list', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/characters/:id`, name: 'game-character', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/mobs`, name: 'game-mobs-list', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/mobs/:id`, name: 'game-mob', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/items`, name: 'game-items-list', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/items/:itemId`, name: 'game-item', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/music`, name: 'game-music-list', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/music/:assetId`, name: 'game-sound', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/images`, name: 'game-images-list', component: GameScreen, props: gameScreenProps },
  {
    path: `${CODE}/images/charset/:setId/:folder/:file`,
    name: 'game-character-layer',
    component: GameScreen,
    props: gameScreenProps,
  },
  { path: `${CODE}/images/:assetId`, name: 'game-image', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/effects`, name: 'game-effects-list', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/effects/:effectId`, name: 'game-effect', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/playground`, name: 'game-playground-list', component: GameScreen, props: gameScreenProps },
  { path: `${CODE}/admin`, name: 'game-admin-list', component: GameScreen, props: gameScreenProps },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export const router = createRouter({
  history: typeof window === 'undefined'
    ? createMemoryHistory()
    : createWebHistory(import.meta.env.BASE_URL),
  routes: appRoutes,
  scrollBehavior: () => ({ top: 0 }),
})

export const currentRoute = computed<AppRoute>(() => appRouteFromVueRoute(router.currentRoute.value))

/** Filter query parameters belong to the list page that owns their namespace. */
function filterNamespaceFor(ide: IdeRoute | null): string | null {
  if (ide?.screen === 'character') return ide.list
  if (ide?.screen !== 'list' || ide.list === 'playground') return null
  return ide.list
}

function idePageKey(ide: IdeRoute | null): string {
  if (!ide) return 'game'
  switch (ide.screen) {
    case 'gameScript':
      return 'gameScript'
    case 'libraryScript':
      return `libraryScript:${ide.libraryId}:${ide.mapId ?? 'game'}`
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

function preservedFilterQuery(namespace: string): Record<string, string | string[]> {
  if (typeof window === 'undefined') return {}
  const search = new URLSearchParams(window.location.search)
  const prefix = `${QUERY_FILTER_PREFIX}${namespace}.`
  const query: Record<string, string | string[]> = {}
  for (const [key, value] of search) {
    if (!key.startsWith(prefix)) continue
    const current = query[key]
    if (current === undefined) query[key] = value
    else if (Array.isArray(current)) current.push(value)
    else query[key] = [current, value]
  }
  return query
}

function navigationLocation(route: AppRoute, preserveFilters: boolean): RouteLocationRaw {
  const location = appRouteLocation(route)
  if (preserveFilters && route.kind === 'game') {
    const namespace = filterNamespaceFor(route.ide)
    if (namespace) {
      location.query = {
        ...preservedFilterQuery(namespace),
        ...location.query,
      }
    }
  }
  return location
}

export function navigate(route: AppRoute, options: { replace?: boolean } = {}): void {
  const current = currentRoute.value
  const preserveFilters = pageKeyForRoute(route) === pageKeyForRoute(current)
  const location = navigationLocation(route, preserveFilters)
  const resolved = router.resolve(location)
  if (resolved.fullPath === router.currentRoute.value.fullPath) return
  if (options.replace) void router.replace(location)
  else void router.push(location)
}

export function ideViewKey(route: IdeRoute): string {
  switch (route.screen) {
    case 'gameScript':
      return 'gameScript'
    case 'libraryScript':
      return `libraryScript:${route.libraryId}:${route.mapId ?? 'game'}`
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
