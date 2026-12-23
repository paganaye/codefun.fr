import type { MapResizeAnchor } from './mapResize'

/** Edits the map name, music and size in one save. */
export interface MapSettingsRequest {
  mapId: string
  name: string
  music: string
  width: number
  height: number
  anchor: MapResizeAnchor
  category?: string
  tags?: string[]
  custom?: Record<string, unknown>
}
