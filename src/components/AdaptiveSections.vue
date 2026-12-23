<script setup lang="ts" generic="T extends { id: string; label: string; count?: number }">
import { computed, ref, useId, watch } from 'vue'
import { useContainerWidth } from '@/composables/useContainerWidth'

const props = withDefaults(defineProps<{
  sections: T[]
  breakpoint?: number
  ariaLabel?: string
  accordionMode?: 'single' | 'multiple'
  defaultActiveId?: string | null
}>(), {
  breakpoint: 480,
  ariaLabel: 'Sections',
  accordionMode: 'single',
  defaultActiveId: null,
})

const emit = defineEmits<{
  select: [id: string]
}>()

const root = ref<HTMLElement | null>(null)
const width = useContainerWidth(root)
const isTabs = computed(() => width.value >= props.breakpoint)
const uid = useId()

const activeId = ref<string | null>(
  props.defaultActiveId ?? props.sections[0]?.id ?? null,
)
const openIds = ref(new Set<string>(activeId.value ? [activeId.value] : []))

watch(
  () => props.sections.map((section) => section.id),
  (ids) => {
    const valid = new Set(ids)
    openIds.value = new Set([...openIds.value].filter((id) => valid.has(id)))

    if (!activeId.value || !valid.has(activeId.value)) {
      activeId.value = ids[0] ?? null
    }
  },
)

watch(isTabs, (tabs) => {
  if (tabs) {
    const firstOpen = [...openIds.value].find((id) =>
      props.sections.some((section) => section.id === id),
    )
    activeId.value = firstOpen ?? activeId.value ?? props.sections[0]?.id ?? null
  } else if (activeId.value && !openIds.value.has(activeId.value)) {
    openIds.value = props.accordionMode === 'single'
      ? new Set([activeId.value])
      : new Set([...openIds.value, activeId.value])
  }
})

function selectTab(id: string): void {
  activeId.value = id
  emit('select', id)
}

function toggleAccordion(id: string): void {
  const next = new Set(openIds.value)

  if (next.has(id)) {
    next.delete(id)
  } else {
    if (props.accordionMode === 'single') next.clear()
    next.add(id)
  }

  openIds.value = next
  if (next.has(id)) {
    activeId.value = id
    emit('select', id)
  }
}

function onTabKeydown(event: KeyboardEvent, index: number): void {
  const last = props.sections.length - 1
  let target = -1

  if (event.key === 'ArrowDown') target = index === last ? 0 : index + 1
  else if (event.key === 'ArrowUp') target = index === 0 ? last : index - 1
  else if (event.key === 'Home') target = 0
  else if (event.key === 'End') target = last

  if (target < 0) return

  event.preventDefault()
  const nextSection = props.sections[target]
  if (!nextSection) return
  selectTab(nextSection.id)

  const buttons = (event.currentTarget as HTMLElement)
    .parentElement
    ?.querySelectorAll<HTMLElement>('[role="tab"]')
  buttons?.[target]?.focus()
}

const domId = (kind: string, index: number) => `${uid}-${kind}-${index}`
const tabId = (index: number) => domId('tab', index)
const panelId = (index: number) => domId('panel', index)
const headerId = (index: number) => domId('header', index)
const bodyId = (index: number) => domId('body', index)
</script>

<template>
  <div
    ref="root"
    class="adaptive-sections"
    :class="{ 'adaptive-sections--tabs': isTabs }"
  >
    <nav
      v-if="isTabs"
      class="adaptive-sections__nav"
      role="tablist"
      aria-orientation="vertical"
      :aria-label="ariaLabel"
    >
      <button
        v-for="(section, index) in sections"
        :id="tabId(index)"
        :key="section.id"
        type="button"
        role="tab"
        class="adaptive-sections__tab"
        :class="{ 'adaptive-sections__tab--active': activeId === section.id }"
        :aria-selected="activeId === section.id"
        :aria-controls="panelId(index)"
        :tabindex="activeId === section.id ? 0 : -1"
        @click="selectTab(section.id)"
        @keydown="onTabKeydown($event, index)"
      >
        <slot name="tab" :section="section">
          <span>{{ section.label }}</span>
          <span v-if="section.count !== undefined" class="adaptive-sections__count">
            {{ section.count }}
          </span>
        </slot>
      </button>
    </nav>

    <div class="adaptive-sections__panels">
      <section
        v-for="(section, index) in sections"
        v-show="!isTabs || activeId === section.id"
        :id="panelId(index)"
        :key="section.id"
        class="adaptive-sections__section"
        :role="isTabs ? 'tabpanel' : undefined"
        :aria-labelledby="isTabs ? tabId(index) : headerId(index)"
      >
        <button
          v-if="!isTabs"
          :id="headerId(index)"
          type="button"
          class="adaptive-sections__header"
          :aria-expanded="openIds.has(section.id)"
          :aria-controls="bodyId(index)"
          @click="toggleAccordion(section.id)"
        >
          <span
            class="adaptive-sections__chevron"
            :class="{ 'adaptive-sections__chevron--open': openIds.has(section.id) }"
            aria-hidden="true"
          >
            ▸
          </span>

          <slot name="header" :section="section">
            <span>{{ section.label }}</span>
            <span v-if="section.count !== undefined" class="adaptive-sections__count">
              {{ section.count }}
            </span>
          </slot>
        </button>

        <div
          v-show="isTabs || openIds.has(section.id)"
          :id="bodyId(index)"
          class="adaptive-sections__body"
        >
          <slot name="content" :section="section" />
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.adaptive-sections {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 6px;
  container-type: inline-size;
}

.adaptive-sections--tabs {
  display: grid;
  grid-template-columns: minmax(140px, 32%) minmax(0, 1fr);
  align-items: start;
  gap: 8px;
}

.adaptive-sections__nav {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-1);
}

.adaptive-sections--tabs .adaptive-sections__nav {
  position: sticky;
  top: var(--adaptive-sections-sticky-top, 0px);
  align-self: start;
  z-index: 2;
}

.adaptive-sections__tab {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text-muted);
  font: inherit;
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-align: left;
  cursor: pointer;
}

.adaptive-sections__tab:hover {
  color: var(--ed-text);
}

.adaptive-sections__tab--active {
  border-color: var(--ed-border-active);
  background: var(--ed-surface-3);
  color: var(--ed-accent);
}

.adaptive-sections__section {
  min-width: 0;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 4px;
  background: var(--ed-surface-2);
  overflow: hidden;
}

.adaptive-sections--tabs .adaptive-sections__section {
  border-color: var(--ed-border);
  background: var(--ed-surface-1);
}

.adaptive-sections__header {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 36px;
  padding: 4px 8px;
  border: 0;
  background: transparent;
  color: var(--ed-text);
  font: inherit;
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-align: left;
  cursor: pointer;
}

.adaptive-sections__header:hover {
  background: rgba(255, 255, 255, 0.035);
}

.adaptive-sections__chevron {
  flex: 0 0 14px;
  color: var(--ed-text-faint);
  transition: transform 120ms ease;
}

.adaptive-sections__chevron--open {
  transform: rotate(90deg);
}

.adaptive-sections__body {
  padding: 8px;
  border-top: 1px solid var(--ed-border-soft);
}

.adaptive-sections__count {
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.adaptive-sections__section:focus-within {
  border-color: var(--ed-border-active);
}
</style>
