import {
  Comment,
  Fragment,
  Teleport,
  Text,
  cloneVNode,
  defineComponent,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  ref,
  watch,
  type PropType,
  type VNode,
} from 'vue'
import { positionPopup } from '@/composables/popupAnchor'
import './toolbarOverflow.css'

function isVNode(value: unknown): value is VNode {
  return Boolean(value && typeof value === 'object' && 'type' in value)
}

function flattenItems(vnodes: VNode[]): VNode[] {
  const items: VNode[] = []
  for (const vnode of vnodes) {
    if (vnode.type === Fragment) {
      const children = Array.isArray(vnode.children) ? vnode.children : []
      items.push(...flattenItems(children.filter(isVNode)))
      continue
    }
    if (vnode.type === Comment || vnode.type === Text) continue
    items.push(vnode)
  }
  return items
}

function itemTypeLabel(vnode: VNode): string {
  if (typeof vnode.type === 'string') return vnode.type
  if (vnode.type && typeof vnode.type === 'object') {
    const component = vnode.type as { name?: string; __name?: string }
    return component.name ?? component.__name ?? 'component'
  }
  return String(vnode.type)
}

function itemsSignature(items: VNode[]): string {
  return items
    .map((vnode, index) => `${itemTypeLabel(vnode)}:${String(vnode.key ?? `#${index}`)}`)
    .join('|')
}

const OVERFLOW_BUTTON_WIDTH = 38

export default defineComponent({
  name: 'ToolbarOverflow',
  props: {
    gap: { type: Number, default: 4 },
    keepKey: { type: [String, Number] as PropType<string | number | null>, default: null },
    measureKey: { type: String, default: '' },
  },
  setup(props, { slots }) {
    const rootEl = ref<HTMLElement | null>(null)
    const stripEl = ref<HTMLElement | null>(null)
    const buttonEl = ref<HTMLElement | null>(null)
    const menuEl = ref<HTMLElement | null>(null)
    const showAll = ref(true)
    const menuOpen = ref(false)
    const menuStyle = ref<Record<string, string>>({})
    const windowStart = ref(0)
    const windowEnd = ref(0)
    const itemWidths = ref<number[]>([])
    const itemKeys = ref<Array<string | number | undefined>>([])
    let measureToken = 0
    let resizeObserver: ResizeObserver | null = null
    let lastSignature = ''
    let measuredSignature = ''
    let lastKeys: Array<string | number | undefined> = []

    function closeMenu(): void {
      if (!menuOpen.value) return
      menuOpen.value = false
      document.removeEventListener('pointerdown', onDocumentPointerDown, true)
      document.removeEventListener('keydown', onDocumentKeydown)
      document.removeEventListener('scroll', positionMenu, true)
      window.removeEventListener('resize', positionMenu)
    }

    function onDocumentPointerDown(event: PointerEvent): void {
      if (!(event.target instanceof Node)) return
      if (rootEl.value?.contains(event.target)) return
      if (menuEl.value?.contains(event.target)) return
      closeMenu()
    }

    function onDocumentKeydown(event: KeyboardEvent): void {
      if (event.key === 'Escape') closeMenu()
    }

    function onMenuClick(event: MouseEvent): void {
      if (!(event.target instanceof Element)) return
      if (event.target.closest('button[aria-haspopup]')) return
      if (event.target.closest('input, select, textarea, label')) return
      if (event.target.closest('button')) closeMenu()
    }

    function onMenuChange(event: Event): void {
      if (event.target instanceof Element && event.target.closest('select')) closeMenu()
    }

    function layout(): void {
      const root = rootEl.value
      const widths = itemWidths.value
      const count = itemKeys.value.length
      if (!root || !count || widths.length !== count) {
        windowStart.value = 0
        windowEnd.value = count
        return
      }
      const totalWidth = widths.reduce((sum, width) => sum + width, 0)
        + Math.max(0, count - 1) * props.gap
      if (totalWidth <= root.clientWidth) {
        windowStart.value = 0
        windowEnd.value = count
        if (menuOpen.value) closeMenu()
        return
      }
      const available = Math.max(0, root.clientWidth - OVERFLOW_BUTTON_WIDTH - props.gap)
      const keepIndex = props.keepKey == null
        ? -1
        : itemKeys.value.findIndex(
            (key) => key != null && String(key) === String(props.keepKey),
          )
      let fitCount = 0
      let used = 0
      for (let index = 0; index < widths.length; index += 1) {
        const next = used + (widths[index] ?? 0) + (index > 0 ? props.gap : 0)
        if (next > available) break
        used = next
        fitCount += 1
      }
      if (keepIndex < 0 || keepIndex < fitCount) {
        windowStart.value = 0
        windowEnd.value = fitCount
      } else {
        let start = keepIndex
        used = widths[keepIndex] ?? 0
        while (start > 0) {
          const next = used + (widths[start - 1] ?? 0) + props.gap
          if (next > available) break
          used = next
          start -= 1
        }
        windowStart.value = start
        windowEnd.value = keepIndex + 1
      }
      if (menuOpen.value && windowStart.value === 0 && windowEnd.value === count) {
        closeMenu()
      }
    }

    async function measure(): Promise<void> {
      const token = ++measureToken
      closeMenu()
      measuredSignature = lastSignature
      const keys = lastKeys.slice()
      showAll.value = true
      await nextTick()
      if (token !== measureToken) return
      const strip = stripEl.value
      if (!strip) {
        showAll.value = false
        return
      }
      const nodes = Array.from(strip.children).filter(
        (element): element is HTMLElement =>
          element instanceof HTMLElement && element.classList.contains('toolbar-overflow-slot'),
      )
      itemWidths.value = keys.map((_, index) => {
        const child = nodes[index]?.firstElementChild
        return child ? child.getBoundingClientRect().width : 0
      })
      itemKeys.value = keys
      showAll.value = false
      layout()
      await nextTick()
      if (token !== measureToken) return
      layout()
    }

    function positionMenu(): void {
      if (!menuOpen.value) return
      const button = buttonEl.value
      const menu = menuEl.value
      if (!button || !menu) return
      positionPopup(menu, {
        trigger: button,
        align: 'end',
        offset: 2,
        margin: 8,
      })
      menuStyle.value = {}
    }

    function toggleMenu(): void {
      if (menuOpen.value) {
        closeMenu()
        return
      }
      menuStyle.value = { visibility: 'hidden' }
      menuOpen.value = true
      document.addEventListener('pointerdown', onDocumentPointerDown, true)
      document.addEventListener('keydown', onDocumentKeydown)
      document.addEventListener('scroll', positionMenu, true)
      window.addEventListener('resize', positionMenu)
      void nextTick(positionMenu)
    }

    function updateLayoutFromResize(): void {
      if (
        itemWidths.value.length !== itemKeys.value.length
        || (itemWidths.value.length > 0 && itemWidths.value.every((width) => width === 0))
      ) {
        void measure()
        return
      }
      layout()
    }

    watch(
      () => props.measureKey,
      () => {
        void measure()
      },
    )

    watch(
      () => props.keepKey,
      () => layout(),
    )

    watch(rootEl, (element) => {
      resizeObserver?.disconnect()
      resizeObserver = null
      if (!element) return
      resizeObserver = new ResizeObserver(updateLayoutFromResize)
      resizeObserver.observe(element)
    })

    onMounted(() => {
      void measure()
    })

    onUpdated(() => {
      if (lastSignature !== measuredSignature) void measure()
    })

    onBeforeUnmount(() => {
      measureToken += 1
      closeMenu()
      resizeObserver?.disconnect()
    })

    return () => {
      const raw = slots.default?.() ?? []
      const items = flattenItems(raw)
      lastKeys = items.map((vnode) =>
        typeof vnode.key === 'string' || typeof vnode.key === 'number' ? vnode.key : undefined,
      )
      lastSignature = itemsSignature(items)
      const measuring = showAll.value
      const visible = measuring ? items : items.slice(windowStart.value, windowEnd.value)
      const overflow = measuring
        ? []
        : [...items.slice(0, windowStart.value), ...items.slice(windowEnd.value)]
      const renderItem = (vnode: VNode, index: number, inMenu: boolean): VNode => {
        const key = vnode.key != null ? `key:${String(vnode.key)}` : `index:${index}`
        const child = !inMenu && measuring ? cloneVNode(vnode, { style: { flex: '0 0 auto' } }) : vnode
        return h(
          'div',
          {
            key: `${inMenu ? 'menu' : 'bar'}:${key}`,
            class: inMenu ? 'toolbar-overflow-menu-item' : 'toolbar-overflow-slot',
          },
          [child],
        )
      }
      const strip = h(
        'div',
        {
          ref: stripEl,
          class: 'toolbar-overflow-strip',
        },
        visible.map((vnode, index) => renderItem(vnode, index, false)),
      )
      const button = overflow.length
        ? h(
            'button',
            {
              ref: buttonEl,
              type: 'button',
              class: 'toolbar-overflow-button',
              title: `Show ${overflow.length} more control${overflow.length === 1 ? '' : 's'}`,
              'aria-label': `Show ${overflow.length} more control${overflow.length === 1 ? '' : 's'}`,
              'aria-expanded': menuOpen.value,
              'aria-haspopup': 'menu',
              onPointerdown: (event: PointerEvent) => event.stopPropagation(),
              onClick: (event: MouseEvent) => {
                event.stopPropagation()
                toggleMenu()
              },
            },
            [
              h(
                'svg',
                {
                  class: 'toolbar-overflow-chevron',
                  viewBox: '0 0 12 12',
                  'aria-hidden': 'true',
                },
                [h('path', { d: 'M2 4l4 4 4-4' })],
              ),
              h(
                'span',
                { class: 'toolbar-overflow-count', 'aria-hidden': 'true' },
                String(overflow.length),
              ),
            ],
          )
        : null
      const menu = overflow.length && menuOpen.value
        ? h(Teleport, { to: 'body' }, [
            h(
              'div',
              {
                ref: menuEl,
                class: 'toolbar-overflow-menu',
                role: 'menu',
                style: menuStyle.value,
                onPointerdown: (event: PointerEvent) => event.stopPropagation(),
                onClick: onMenuClick,
                onChange: onMenuChange,
              },
              overflow.map((vnode, index) => renderItem(vnode, index, true)),
            ),
          ])
        : null
      return h(
        'div',
        {
          ref: rootEl,
          class: 'toolbar-overflow',
          style: { '--toolbar-overflow-gap': `${props.gap}px` },
        },
        [strip, button, menu],
      )
    }
  },
})
