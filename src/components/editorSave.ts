interface EditorSaveOptions<T> {
  saveDocument?: (payload: T, forceNew: boolean) => Promise<boolean>
  payload: T
  forceNew: boolean
  label: string
}

/** Runs an editor document save and reports autosave failures. */
export async function saveEditorDocument<T>(options: EditorSaveOptions<T>): Promise<boolean> {
  const context = options.forceNew ? `${options.label} save as` : options.label
  if (!options.saveDocument) {
    console.error(`[autosave] ${context} failed: no save handler`)
    return false
  }
  try {
    const saved = await options.saveDocument(options.payload, options.forceNew)
    if (!saved) {
      console.error(`[autosave] ${context} failed`)
      return false
    }
    return true
  } catch (error) {
    console.error(`[autosave] ${context} failed`, error)
    return false
  }
}
