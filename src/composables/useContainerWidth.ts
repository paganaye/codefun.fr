import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

export function useContainerWidth(target: Ref<HTMLElement | null>) {
  const width = ref(0)
  let observer: ResizeObserver | undefined

  onMounted(() => {
    const element = target.value
    if (!element) return

    width.value = element.getBoundingClientRect().width
    if (typeof ResizeObserver === 'undefined') return

    observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) width.value = entry.contentRect.width
    })
    observer.observe(element)
  })

  onBeforeUnmount(() => observer?.disconnect())

  return width
}
