<script setup lang="ts">
import { computed, useSlots } from 'vue'

let nextAccordionId = 0

const props = withDefaults(defineProps<{
  open?: boolean
  collapsible?: boolean
  disabled?: boolean
  compact?: boolean
}>(), {
  open: false,
  collapsible: true,
  disabled: false,
  compact: false,
})

const emit = defineEmits<{
  'update:open': [open: boolean]
}>()

const slots = useSlots()
const bodyId = `accordion-section-${++nextAccordionId}`
const hasBody = computed(() => Boolean(slots.default))
const canCollapse = computed(() => props.collapsible && hasBody.value && !props.disabled)
const showBody = computed(() => hasBody.value && (!canCollapse.value || props.open))

function toggle(): void {
  if (!canCollapse.value) return
  emit('update:open', !props.open)
}

function onHeaderKeydown(event: KeyboardEvent): void {
  if (!canCollapse.value || event.target !== event.currentTarget) return
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  toggle()
}
</script>

<template>
  <article
    class="accordion-section"
    :class="{
      'accordion-section--open': showBody,
      'accordion-section--static': !canCollapse,
    }"
  >
    <header
      class="accordion-header"
      :role="canCollapse ? 'button' : undefined"
      :tabindex="canCollapse ? 0 : undefined"
      :aria-expanded="canCollapse ? open : undefined"
      :aria-controls="canCollapse ? bodyId : undefined"
      @click="toggle"
      @keydown="onHeaderKeydown"
    >
      <span
        class="accordion-chevron"
        :class="{ 'accordion-chevron--open': open }"
        aria-hidden="true"
      >▸</span>
      <div class="accordion-header-content">
        <slot name="header" />
      </div>
    </header>
    <div
      v-if="showBody"
      :id="bodyId"
      class="accordion-body"
      :class="{ 'accordion-body--compact': compact }"
    >
      <slot />
    </div>
  </article>
</template>

<style scoped>
.accordion-section {
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 4px;
  background: var(--ed-surface-2);
  overflow: hidden;
}

.accordion-section + .accordion-section {
  margin-top: 6px;
}

.accordion-section--open {
  border-color: var(--ed-border-active);
}

.accordion-header {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  padding: 4px 6px;
  cursor: pointer;
}

.accordion-section--static .accordion-header {
  cursor: default;
}

.accordion-header:hover {
  background: rgba(255, 255, 255, 0.035);
}

.accordion-header:focus-visible {
  outline: 1px solid var(--ed-link);
  outline-offset: -2px;
}

.accordion-chevron {
  display: inline-block;
  width: 16px;
  flex: 0 0 16px;
  color: var(--ed-text-faint);
  text-align: center;
  transition: transform 120ms ease;
}

.accordion-chevron--open {
  transform: rotate(90deg);
}

.accordion-header-content {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  align-items: center;
  gap: 6px;
}

.accordion-body {
  padding: 10px 12px 12px 56px;
  border-top: 1px solid var(--ed-border-soft);
  background: var(--ed-surface-2);
}

.accordion-body--compact {
  padding: 6px 8px 8px;
}
</style>
