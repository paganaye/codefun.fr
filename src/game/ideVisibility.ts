export type MapPaintLayer =
  | 'ground'
  | 'surface'
  | 'decor'
  | 'wallInt'
  | 'wallExt'
  | 'roof'
  | 'npc'

/** Layers exposed as checkboxes in the map editor's visible-layer dropdown. */
export type MapVisibleLayer = Exclude<MapPaintLayer, 'npc'> | 'actors'

/** Layers the IDE map preview can show or hide independently. */
export interface IdeLayerVisibility {
  roofs: boolean
  walls: boolean
  decorations: boolean
  floors: boolean
  actors: boolean
  ground?: boolean
  surface?: boolean
  decor?: boolean
  wallExt?: boolean
  wallInt?: boolean
  roof?: boolean
}
