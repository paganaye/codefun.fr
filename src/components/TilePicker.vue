<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TileThumb from '@/components/TileThumb.vue'

export interface PickerThumb {
  url: string
  w: number
  h: number
  anim: number
  variants: number
  variant?: number
  fps?: number
}

export interface PickerOption {
  value: string
  label: string
  /** Cellule de la planche à afficher ; absente pour « Aucun ». */
  thumb?: PickerThumb
}

const props = withDefaults(defineProps<{
  title: string
  value: string
  options: PickerOption[]
  createLabel?: string
  /** Affiche un choix de variante après le choix de l'asset. */
  chooseVariant?: boolean
  /** Variante actuellement sélectionnée, pour le surlignage. */
  variant?: number
  /** Masque le badge ×N quand les variantes sont choisies automatiquement. */
  hideVariantBadge?: boolean
}>(), {
  chooseVariant: false,
  variant: 0,
  hideVariantBadge: false,
})

const emit = defineEmits<{
  select: [value: string, variant?: number]
  create: []
  close: []
}>()

const selected = ref(props.value)

watch(
  () => props.value,
  (value) => {
    selected.value = value
  },
)

const selectedOption = computed(() =>
  props.options.find((option) => option.value === selected.value),
)
const selectedVariants = computed(() => Math.max(1, selectedOption.value?.thumb?.variants ?? 1))

function chooseOption(option: PickerOption): void {
  if (!props.chooseVariant || (option.thumb?.variants ?? 1) <= 1) {
    emit('select', option.value)
    return
  }
  selected.value = option.value
}

function selectVariant(variant: number): void {
  emit('select', selected.value, variant)
}

const closeButton = ref<HTMLButtonElement | null>(null)

function onKeydown(event: KeyboardEvent): void {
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
  <div class="picker-backdrop" @click.self="emit('close')" @keydown.stop>
    <section class="picker" role="dialog" aria-modal="true" :aria-label="title">
      <header class="picker-header">
        <strong>{{ title }}</strong>
        <button ref="closeButton" type="button" class="picker-close" aria-label="Close" @click="emit('close')">
          ×
        </button>
      </header>

      <div class="picker-grid">
        <button
          v-for="option in options"
          :key="option.value"
          type="button"
          class="picker-option"
          :class="{ 'picker-option--selected': option.value === (chooseVariant ? selected : value) }"
          @click="chooseOption(option)"
        >
          <span class="picker-swatch" :class="{ 'picker-swatch--empty': !option.thumb }">
            <TileThumb v-if="option.thumb" v-bind="option.thumb" :size="64" />
            <span v-if="!hideVariantBadge && (option.thumb?.variants ?? 1) > 1" class="picker-variants">
              ×{{ option.thumb?.variants }}
            </span>
          </span>
          <span class="picker-label">{{ option.label }}</span>
        </button>

        <button
          v-if="createLabel"
          type="button"
          class="picker-option picker-option--create"
          @click="emit('create')"
        >
          <span class="picker-swatch picker-swatch--create">+</span>
          <span class="picker-label">{{ createLabel }}</span>
        </button>
      </div>

      <div v-if="chooseVariant && selectedOption && selectedVariants > 1" class="picker-variant-panel">
        <strong>Choose a variant</strong>
        <div class="picker-variant-grid">
          <button
            v-for="index in selectedVariants"
            :key="index"
            type="button"
            class="picker-variant"
            :class="{ 'picker-variant--selected': variant === index - 1 }"
            @click="selectVariant(index - 1)"
          >
            <TileThumb
              v-if="selectedOption.thumb"
              v-bind="selectedOption.thumb"
              :variant="index - 1"
              :size="48"
            />
            <span>{{ index }}</span>
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.picker-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1100;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(5 8 20 / 60%);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.picker {
  display: flex;
  width: min(470px, calc(100vw - 32px));
  max-height: min(82vh, 620px);
  flex-direction: column;
  overflow: hidden;
  border: 2px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  box-shadow: 0 18px 48px rgb(0 0 0 / 55%);
}

.picker-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  background: var(--ed-surface-3);
  border-bottom: 1px solid var(--ed-border-soft);
  font-size: calc(14px * var(--editor-text-scale, 1));
}

.picker-close {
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

.picker-close:hover {
  background: var(--ed-border-accent);
}

.picker-grid {
  display: grid;
  min-height: 0;
  flex: 1 1 auto;
  grid-template-columns: repeat(auto-fit, minmax(88px, 1fr));
  align-content: start;
  gap: 8px;
  padding: 14px;
  overflow-y: auto;
}

.picker-variant-panel {
  display: flex;
  max-height: 42vh;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 8px;
  padding: 0 14px 14px;
  overflow-y: auto;
  border-top: 1px solid var(--ed-border-soft);
  background: var(--ed-surface-2);
  box-shadow: 0 -8px 18px rgb(0 0 0 / 28%);
}

.picker-variant-panel strong {
  padding-top: 10px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.picker-variant-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(58px, 1fr));
  gap: 6px;
}

.picker-variant {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 4px;
  border: 2px solid transparent;
  border-radius: 4px;
  background: var(--ed-surface-2);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1)); line-height: 1.2; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.picker-variant:hover,
.picker-variant--selected {
  border-color: var(--ed-accent);
  color: var(--ed-accent-soft);
}

.picker-option {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 8px 6px;
  border: 2px solid transparent;
  border-radius: 5px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  font: inherit;
  cursor: pointer;
}

.picker-option:hover {
  border-color: var(--ed-border-accent);
}

.picker-option--selected {
  border-color: var(--ed-accent);
  background: var(--ed-button-bg);
}

.picker-option--create {
  border: 2px dashed var(--ed-border-accent);
  background: var(--ed-surface-3);
}

.picker-option--create:hover {
  border-color: var(--ed-accent);
}

.picker-swatch--create {
  display: grid;
  place-items: center;
  border: 1px dashed var(--ed-text-faint);
  background: var(--ed-surface-1);
  color: var(--ed-accent);
  font-size: calc(30px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
}

.picker-swatch {
  position: relative;
  width: 64px;
  height: 64px;
  overflow: hidden;
  border: 1px solid rgb(0 0 0 / 35%);
  border-radius: 4px;
  background: var(--ed-surface-1);
}

.picker-variants {
  position: absolute;
  right: 2px;
  bottom: 2px;
  min-width: 15px;
  padding: 1px 3px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-0);
  color: var(--ed-accent);
  font-weight: 700;
  font-size: calc(9px * var(--editor-text-scale, 1));
  line-height: 1.15;
  text-align: center;
  font-family: system-ui, sans-serif;
  pointer-events: none;
}

.picker-swatch--empty {
  background:
    linear-gradient(45deg, var(--ed-border-soft) 25%, transparent 25% 75%, var(--ed-border-soft) 75%),
    linear-gradient(45deg, var(--ed-border-soft) 25%, var(--ed-surface-1) 25% 75%, var(--ed-border-soft) 75%);
  background-position: 0 0, 8px 8px;
  background-size: 16px 16px;
}

.picker-label {
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
  line-height: 1.2;
  text-align: center;
}
</style>
