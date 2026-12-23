import { computed, reactive, watch } from 'vue'

export type EditorTheme = 'dark' | 'light' | 'auto'
export type EditorScale = 'small' | 'medium' | 'large'
export type EditorLayout = 'dense' | 'medium' | 'airy'

const ICON_PIXELS: Record<EditorScale, number> = { small: 16, medium: 20, large: 24 }

export interface EditorPreferences {
  theme: EditorTheme
  iconSize: EditorScale
  textSize: EditorScale
  showBarLabels: boolean
  layout: EditorLayout
}

const STORAGE_KEY = 'codefun.editor.preferences.v1'

const DEFAULT_PREFERENCES: EditorPreferences = {
  theme: 'auto',
  iconSize: 'medium',
  textSize: 'medium',
  showBarLabels: false,
  layout: 'medium',
}

function loadPreferences(): EditorPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PREFERENCES }
    const data = JSON.parse(raw) as Partial<EditorPreferences>
    return {
      theme: data.theme === 'dark' || data.theme === 'light' ? data.theme : 'auto',
      iconSize: data.iconSize === 'small' || data.iconSize === 'large' ? data.iconSize : 'medium',
      textSize: data.textSize === 'small' || data.textSize === 'large' ? data.textSize : 'medium',
      showBarLabels: typeof data.showBarLabels === 'boolean' ? data.showBarLabels : false,
      layout: data.layout === 'dense' || data.layout === 'airy' ? data.layout : 'medium',
    }
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

const preferences = reactive<EditorPreferences>(loadPreferences())
let initialized = false

export const editorIconPixels = computed(() => ICON_PIXELS[preferences.iconSize])

function resolveTheme(mode: EditorTheme): 'dark' | 'light' {
  if (mode !== 'auto') return mode
  if (typeof window === 'undefined') return 'dark'
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

function applyPreferences(): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset.editorTheme = resolveTheme(preferences.theme)
  root.dataset.editorThemeMode = preferences.theme
  root.dataset.editorIconSize = preferences.iconSize
  root.dataset.editorTextSize = preferences.textSize
  root.dataset.editorBarLabels = String(preferences.showBarLabels)
  root.dataset.editorLayout = preferences.layout
}

function savePreferences(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences))
  } catch {
    // localStorage indisponible : les preferences restent en memoire.
  }
}

export function initEditorPreferences(): void {
  if (initialized || typeof window === 'undefined') return
  initialized = true
  applyPreferences()
  watch(
    preferences,
    () => {
      applyPreferences()
      savePreferences()
    },
    { deep: true },
  )
  const media = window.matchMedia('(prefers-color-scheme: light)')
  media.addEventListener('change', () => {
    if (preferences.theme === 'auto') applyPreferences()
  })
}

export function useEditorPreferences() {
  return {
    preferences,
    resolvedTheme: computed(() => resolveTheme(preferences.theme)),
  }
}
