<script setup lang="ts">
import { injectUiActive, isUiActive } from '@/components/uiActive'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import LayerThumb from '@/components/LayerThumb.vue'

export interface LayerOption {
  value: string
  label: string
  url: string
  backed: boolean
}

const props = defineProps<{
  title: string
  value: string
  options: LayerOption[]
}>()

const emit = defineEmits<{
  select: [value: string]
  close: []
}>()

const uiActive = injectUiActive()
const closeButton = ref<HTMLButtonElement | null>(null)

function onKeydown(event: KeyboardEvent): void {
  if (!isUiActive(uiActive)) return
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  emit('close')
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown, true)
  closeButton.value?.focus()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true)
})
</script>

<template>
  <div class="layer-picker-backdrop" @click.self="emit('close')" @keydown.stop>
    <section class="layer-picker" role="dialog" aria-modal="true" :aria-label="props.title">
      <header class="layer-picker-header">
        <strong>{{ props.title }}</strong>
        <button
          ref="closeButton"
          type="button"
          class="layer-picker-close"
          aria-label="Close"
          @click="emit('close')"
        >
          ×
        </button>
      </header>

      <div class="layer-picker-grid">
        <button
          type="button"
          class="layer-picker-option"
          :class="{ 'layer-picker-option--selected': props.value === '' }"
          @click="emit('select', '')"
        >
          <span class="layer-picker-none">None</span>
          <span class="layer-picker-label">None</span>
        </button>

        <button
          v-for="option in props.options"
          :key="option.value"
          type="button"
          class="layer-picker-option"
          :class="{ 'layer-picker-option--selected': props.value === option.value }"
          @click="emit('select', option.value)"
        >
          <LayerThumb :url="option.url" :backed="option.backed" :size="36" />
          <span class="layer-picker-label">{{ option.label }}</span>
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.layer-picker-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1100;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(5 8 20 / 60%);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.layer-picker {
  width: min(560px, calc(100vw - 32px));
  max-height: min(84vh, 680px);
  overflow-y: auto;
  border: 2px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  box-shadow: 0 18px 48px rgb(0 0 0 / 55%);
}

.layer-picker-header {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--ed-border-soft);
  background: var(--ed-surface-3);
  font-size: calc(14px * var(--editor-text-scale, 1));
}

.layer-picker-close {
  width: 30px;
  height: 30px;
  border: 1px solid var(--ed-text-muted);
  border-radius: 4px;
  background: var(--ed-button-bg);
  color: var(--ed-text);
  font-size: calc(18px * var(--editor-text-scale, 1));
  line-height: 1;
  cursor: pointer;
}

.layer-picker-close:hover {
  background: var(--ed-border-accent);
}

.layer-picker-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
  gap: 8px;
  padding: 14px;
}

.layer-picker-option {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 8px 4px;
  border: 2px solid transparent;
  border-radius: 5px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  font: inherit;
  cursor: pointer;
}

.layer-picker-option:hover {
  border-color: var(--ed-border-accent);
}

.layer-picker-option--selected {
  border-color: var(--ed-accent);
  background: var(--ed-button-bg);
}

.layer-picker-none {
  display: grid;
  place-items: center;
  width: 36px;
  height: 72px;
  border: 1px dashed #2a3a70;
  border-radius: 3px;
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.layer-picker-label {
  overflow: hidden;
  width: 100%;
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1));
  line-height: 1.2;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
