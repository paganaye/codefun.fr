import type { MapData } from './GameMap'
import type { MapDocument } from './mapDocument'

export type MapDataLoader = (
  mapId: string,
  options?: { fresh?: boolean },
) => Promise<MapData | null>

export type MapDocumentFactory = (
  mapId: string,
  data: MapData,
) => Promise<MapDocument>

/**
 * Single owner of the live map documents for a game session. The game, the IDE,
 * the previews and the tests all go through this store, so the same map is
 * never instantiated twice.
 */
export class MapStore {
  private readonly documents = new Map<string, MapDocument>()
  private readonly pending = new Map<string, Promise<MapDocument | null>>()

  get(mapId: string): MapDocument | undefined {
    return this.documents.get(mapId)
  }

  add(document: MapDocument): void {
    this.documents.set(document.id, document)
  }

  values(): IterableIterator<MapDocument> {
    return this.documents.values()
  }

  delete(mapId: string): void {
    this.documents.delete(mapId)
    this.pending.delete(mapId)
  }

  clear(): void {
    this.documents.clear()
    this.pending.clear()
  }

  /** Loads a map document once; concurrent callers share the same promise. */
  ensure(
    mapId: string,
    options: { fresh?: boolean },
    loadData: MapDataLoader,
    create: MapDocumentFactory,
  ): Promise<MapDocument | null> {
    const existing = this.documents.get(mapId)
    if (existing) return Promise.resolve(existing)
    const pending = this.pending.get(mapId)
    if (pending) return pending

    let task: Promise<MapDocument | null>
    task = (async () => {
      const data = await loadData(mapId, options)
      if (!data) return null
      const current = this.documents.get(mapId)
      if (current) return current
      const document = await create(mapId, data)
      this.documents.set(mapId, document)
      return document
    })().finally(() => {
      if (this.pending.get(mapId) === task) this.pending.delete(mapId)
    })
    this.pending.set(mapId, task)
    return task
  }
}
