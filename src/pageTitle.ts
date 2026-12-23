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
}

export function appEnvironmentName(): string {
  const hostname = typeof window === 'undefined' ? '' : window.location.hostname
  if (hostname === 'test.codefun.fr') return 'Codefun Test'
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

export function idePageTitle(route: IdeRoute, gameName: string, mapName = ''): string {
  if (route.screen === 'list') {
    return `${IDE_LIST_PAGE_NAMES[route.list]} - ${gameName}`
  }
  if (route.screen === 'map') {
    return `Map - ${mapName || route.mapId} - ${gameName}`
  }
  return `IDE - ${gameName}`
}
