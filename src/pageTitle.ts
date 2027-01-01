import type { IdeListScreen, IdeRoute } from './routing'

const IDE_LIST_PAGE_NAMES: Record<IdeListScreen, string> = {
  maps: 'Maps',
  characters: 'Characters',
  mobs: 'Mobs & Extras',
  items: 'Items',
  images: 'Images',
  music: 'Music',
  effects: 'Effects',
  playground: 'Playground',
  admin: 'Administration',
}

export function appEnvironmentName(): string {
  const hostname = typeof window === 'undefined' ? '' : window.location.hostname
  if (hostname === 'codefun.fr' || hostname === 'www.codefun.fr') return 'Codefun'
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]'
  ) {
    return 'Codefun Local'
  }
  return 'Codefun'
}

export function appTitle(page?: string): string {
  const environment = appEnvironmentName()
  return page ? `${page} - ${environment}` : environment
}

export function setAppTitle(page?: string): void {
  if (typeof document === 'undefined') return
  document.title = appTitle(page)
}

export interface IdePageTitleOptions {
  mapName?: string
  documentName?: string
  documentKind?: string
}

export function idePageTitle(
  route: IdeRoute,
  gameName: string,
  options: IdePageTitleOptions = {},
): string {
  if (route.screen === 'gameScript') {
    return `Game script - ${gameName}`
  }
  if (route.screen === 'libraryScript') {
    return route.mapId
      ? `Library map ${route.mapId} - ${gameName}`
      : `Library script - ${gameName}`
  }
  if (route.screen === 'list') {
    return `${IDE_LIST_PAGE_NAMES[route.list]} - ${gameName}`
  }
  if (route.screen === 'map') {
    return `Map - ${options.mapName || route.mapId} - ${gameName}`
  }
  if (route.screen === 'image') {
    return `${options.documentName || route.assetId} - Image - ${gameName}`
  }
  if (route.screen === 'characterLayer') {
    return `${route.file.replace(/\.(png|json)$/i, '')} - Layer - ${gameName}`
  }
  if (route.screen === 'item') {
    return `${options.documentName || route.itemId} - Item - ${gameName}`
  }
  if (route.screen === 'sound') {
    return `${options.documentName || route.assetId} - Sound - ${gameName}`
  }
  if (route.screen === 'effect') {
    const name = options.documentName || route.effectId
    return options.documentKind
      ? `${name} - ${options.documentKind} - ${gameName}`
      : `${name} - ${gameName}`
  }
  return `Code - ${gameName}`
}
