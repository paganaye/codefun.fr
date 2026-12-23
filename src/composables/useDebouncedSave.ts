import { onScopeDispose, ref } from 'vue'

interface DebouncedSaveOptions {
  delay?: number
  save: () => Promise<boolean>
  onSaved?: () => void
  /** Human-readable document description used if an unexpected error is thrown. */
  label?: () => string
}

/**
 * Debounced autosave used by document editors.
 *
 * The document stays dirty until the server confirms the exact state sent.
 * If another edit happens while a save is in flight, the document remains
 * dirty and the latest state is saved immediately after the current request.
 */
export function useDebouncedSave(options: DebouncedSaveOptions) {
  const dirty = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let saving: Promise<boolean> | null = null

  function clearTimer(): void {
    if (!timer) return
    clearTimeout(timer)
    timer = undefined
  }

  function schedule(): void {
    dirty.value = true
    clearTimer()
    timer = setTimeout(() => {
      timer = undefined
      void flush()
    }, options.delay ?? 450)
  }

  function cancel(): void {
    clearTimer()
    dirty.value = false
  }

  async function saveOnce(): Promise<boolean> {
    clearTimer()
    dirty.value = false
    try {
      const saved = await options.save()
      if (!saved) {
        dirty.value = true
        return false
      }
      options.onSaved?.()
      return true
    } catch (error) {
      dirty.value = true
      const label = options.label?.() ?? 'document'
      console.error(`[autosave] ${label} failed`, error)
      return false
    }
  }

  async function flush(force = false): Promise<boolean> {
    clearTimer()
    while (saving) {
      const ok = await saving
      if (!ok) {
        dirty.value = true
        return false
      }
    }
    if (!dirty.value && !force) return true
    while (dirty.value || force) {
      force = false
      const task = saveOnce()
      saving = task
      const ok = await task
      if (saving === task) saving = null
      if (!ok) return false
    }
    return true
  }

  onScopeDispose(() => {
    clearTimer()
    if (dirty.value) void flush()
  })

  return { dirty, schedule, flush, cancel }
}
