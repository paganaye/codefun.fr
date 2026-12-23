import type { Directive } from 'vue'

export interface PopupAnchorOptions {
  /** Element that anchors the popup. Defaults to the popup's parent element. */
  trigger?: HTMLElement | null
  /** Explicit viewport coordinates, used for pointer-anchored popups. */
  x?: number
  y?: number
  /** Horizontal placement relative to the trigger. */
  align?: 'start' | 'center' | 'end'
  /** Gap between the trigger and the popup. */
  offset?: number
  /** Minimum gap to the viewport edges. */
  margin?: number
}

interface PopupState {
  position: () => void
  update: (options: PopupAnchorOptions) => void
  cleanup: () => void
}

const states = new WeakMap<HTMLElement, PopupState>()

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** Place a popup in viewport coordinates, keeping it inside the viewport. */
export function positionPopup(element: HTMLElement, options: PopupAnchorOptions = {}): void {
  if (typeof window === 'undefined') return
  const margin = options.margin ?? 8
  const offset = options.offset ?? 4
  const rect = element.getBoundingClientRect()
  let left = margin
  let top = margin
  if (options.x !== undefined || options.y !== undefined) {
    left = options.x ?? margin
    top = options.y ?? margin
  } else {
    const trigger = options.trigger ?? element.parentElement
    if (!trigger) return
    const anchor = trigger.getBoundingClientRect()
    if (options.align === 'end') left = anchor.right - rect.width
    else if (options.align === 'center') left = anchor.left + (anchor.width - rect.width) / 2
    else left = anchor.left
    top = anchor.bottom + offset
    if (top + rect.height > window.innerHeight - margin) {
      const above = anchor.top - offset - rect.height
      top = above >= margin ? above : window.innerHeight - margin - rect.height
    }
  }
  const maxLeft = Math.max(margin, window.innerWidth - margin - rect.width)
  const maxTop = Math.max(margin, window.innerHeight - margin - rect.height)
  element.style.position = 'fixed'
  element.style.left = `${Math.round(clamp(left, margin, maxLeft))}px`
  element.style.top = `${Math.round(clamp(top, margin, maxTop))}px`
  element.style.right = 'auto'
  element.style.bottom = 'auto'
}

function createState(element: HTMLElement, initial: PopupAnchorOptions): PopupState {
  let options = initial
  let frame = 0
  const place = (): void => {
    frame = 0
    positionPopup(element, options)
  }
  const schedule = (): void => {
    if (frame) cancelAnimationFrame(frame)
    frame = requestAnimationFrame(place)
  }
  const onResize = (): void => schedule()
  const onScroll = (): void => schedule()
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
  observer?.observe(element)
  window.addEventListener('resize', onResize)
  window.addEventListener('scroll', onScroll, true)
  return {
    position: () => {
      if (frame) {
        cancelAnimationFrame(frame)
        frame = 0
      }
      place()
    },
    update: (next) => {
      options = next
      schedule()
    },
    cleanup: () => {
      if (frame) cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
    },
  }
}

/** Position a popup relative to its trigger, or to explicit coordinates. */
export const vPopupAnchor: Directive<HTMLElement, PopupAnchorOptions | undefined> = {
  mounted(element, binding) {
    const state = createState(element, binding.value ?? {})
    states.set(element, state)
    state.position()
  },
  updated(element, binding) {
    const state = states.get(element)
    if (state) state.update(binding.value ?? {})
  },
  unmounted(element) {
    const state = states.get(element)
    state?.cleanup()
    states.delete(element)
  },
}
