import { inject, onBeforeUnmount, provide, ref, watchEffect, type InjectionKey } from 'vue'

/**
 * Small shared contract for a file edited in a workspace tab.
 * The registry does not hold editor state: every member reads the live
 * state of its component when the workspace needs to flush it.
 */
export interface EditorDocumentIcon {
  url: string
  /** When present, the URL is a tile sheet and must be cropped. */
  tile?: {
    w: number
    h: number
    anim?: number
    variants?: number
    frame?: number
    variant?: number
  }
}

export interface EditorDocumentGuard {
  flush(): Promise<boolean>
  /** Drops pending local changes when the document is being deleted. */
  discard?(): void
  /** Reads the live display name for the workspace title bar. */
  getName?(): string
  /** Updates the display name from the workspace title bar. */
  setName?(name: string): void
  duplicate?(): void
  remove?(): void
  canDuplicate?(): boolean
  canRemove?(): boolean
  getKind?(): string
  getIcon?(): EditorDocumentIcon | null
  iconAction?(): void
  canUseIconAction?(): boolean
}

export interface EditorDocumentRegistry {
  register(tabId: string, guard: EditorDocumentGuard): () => void
  get(tabId: string): EditorDocumentGuard | undefined
  remove(tabId: string): void
  move(oldTabId: string, newTabId: string): void
  flushAll(): Promise<boolean>
}

export function createEditorDocumentRegistry(): EditorDocumentRegistry {
  const entries = new Map<string, EditorDocumentGuard>()
  const revision = ref(0)
  return {
    register(tabId, guard) {
      entries.set(tabId, guard)
      revision.value += 1
      return () => {
        if (entries.get(tabId) !== guard) return
        entries.delete(tabId)
        revision.value += 1
      }
    },
    get(tabId) {
      revision.value
      return entries.get(tabId)
    },
    remove(tabId) {
      if (!entries.delete(tabId)) return
      revision.value += 1
    },
    move(oldTabId, newTabId) {
      if (oldTabId === newTabId) return
      const guard = entries.get(oldTabId)
      if (!guard) return
      entries.delete(oldTabId)
      entries.set(newTabId, guard)
      revision.value += 1
    },
    async flushAll() {
      for (const [tabId, guard] of entries) {
        try {
          const flushed = await guard.flush()
          if (!flushed) {
            console.error(`[autosave] failed to flush tab "${tabId}"`)
            return false
          }
        } catch (error) {
          console.error(`[autosave] failed to flush tab "${tabId}"`, error)
          return false
        }
      }
      return true
    },
  }
}

export const EDITOR_DOCUMENT_REGISTRY: InjectionKey<EditorDocumentRegistry> =
  Symbol('editorDocumentRegistry')

export function provideEditorDocumentRegistry(registry: EditorDocumentRegistry): void {
  provide(EDITOR_DOCUMENT_REGISTRY, registry)
}

export function useEditorDocumentRegistry(): EditorDocumentRegistry | null {
  return inject(EDITOR_DOCUMENT_REGISTRY, null)
}

/** Registers a tab document when a tab id is known and unregisters on unmount. */
export function useEditorDocumentGuard(
  tabId: () => string | undefined,
  guard: EditorDocumentGuard,
): void {
  const registry = useEditorDocumentRegistry()
  if (!registry) return
  let unregister: (() => void) | null = null
  const stop = watchEffect(() => {
    unregister?.()
    unregister = null
    const id = tabId()
    if (id) unregister = registry.register(id, guard)
  })
  onBeforeUnmount(() => {
    stop()
    unregister?.()
  })
}
