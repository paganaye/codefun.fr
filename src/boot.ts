import { DEBUG } from './AppConsts'

interface CodefunBootApi {
  progress: (value: number, label?: string) => void
  done: () => void
  detail?: (label: string) => void
}

declare global {
  interface Window {
    CodefunBoot?: CodefunBootApi
  }
}

export function bootProgress(value: number, label?: string): void {
  window.CodefunBoot?.progress(value, label)
}

export function bootDone(): void {
  window.CodefunBoot?.done()
}

interface ActiveBootPhase {
  id: number
  label: string
}

const activeBootPhases: ActiveBootPhase[] = []
let nextBootPhaseId = 0

function publishBootPhase(): void {
  const current = activeBootPhases[activeBootPhases.length - 1]
  window.CodefunBoot?.detail?.(current?.label ?? '')
}

/**
 * Reports a loading phase for the boot debug subtitle. The returned function
 * removes the phase and falls back to the previous active one. When
 * DEBUG.VERBOSE_STARTUP is off this does nothing.
 */
export function bootPhase(label: string): () => void {
  if (!DEBUG.VERBOSE_STARTUP) return () => {}
  const startedAt = performance.now()
  const id = nextBootPhaseId++
  activeBootPhases.push({ id, label })
  publishBootPhase()
  console.log(`[debug][startup] ${label}: start at ${Math.round(startedAt)} ms`)
  let ended = false
  return () => {
    if (ended) return
    ended = true
    console.log(
      `[debug][startup] ${label}: ${Math.round(performance.now() - startedAt)} ms (at ${Math.round(performance.now())} ms)`,
    )
    const index = activeBootPhases.findIndex((phase) => phase.id === id)
    if (index < 0) return
    activeBootPhases.splice(index, 1)
    publishBootPhase()
  }
}

/** Wraps a promise in a boot debug phase without delaying it. */
export function traceBootPhase<T>(label: string, promise: Promise<T>): Promise<T> {
  if (!DEBUG.VERBOSE_STARTUP) return promise
  const end = bootPhase(label)
  return promise.finally(end)
}
