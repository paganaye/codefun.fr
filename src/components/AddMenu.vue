<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { vPopupAnchor } from '@/composables/popupAnchor'

export interface AddMenuItem {
  id: string
  label: string
  iconPaths?: string[]
  disabled?: boolean
  title?: string
}

const props = withDefaults(defineProps<{
  items: AddMenuItem[]
  label?: string
  disabled?: boolean
}>(), {
  label: 'Add',
  disabled: false,
})

const emit = defineEmits<{
  select: [id: string]
}>()

const root = ref<HTMLElement | null>(null)
const open = ref(false)

function onDocumentPointerDown(event: PointerEvent): void {
  if (!root.value) return
  if (event.target instanceof Node && root.value.contains(event.target)) return
  open.value = false
}

function choose(item: AddMenuItem): void {
  if (item.disabled) return
  open.value = false
  emit('select', item.id)
}

onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocumentPointerDown))
</script>

<template>
  <div ref="root" class="add-menu-wrap">
    <button
      type="button"
      class="add-menu-button"
      :aria-expanded="open"
      :disabled="disabled || !props.items.length"
      @click.stop="open = !open"
    >
      <span class="add-menu-plus">+</span>
      {{ label }}
    </button>
    <div v-if="open" class="add-menu-list" v-popup-anchor>
      <button
        v-for="item in props.items"
        :key="item.id"
        type="button"
        class="add-menu-choice"
        :disabled="item.disabled"
        :title="item.title"
        @click="choose(item)"
      >
        <span v-if="item.iconPaths?.length" class="add-menu-icon">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path v-for="(path, index) in item.iconPaths" :key="index" :d="path" />
          </svg>
        </span>
        {{ item.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.add-menu-wrap {
  position: relative;
}

.add-menu-button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 7px;
  border: 1px solid var(--ed-border-active);
  border-radius: 3px;
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font: inherit;
  cursor: pointer;
}

.add-menu-button:hover:not(:disabled) {
  background: var(--ed-surface-4);
}

.add-menu-button:disabled {
  opacity: 0.45;
  cursor: default;
}

.add-menu-plus {
  font-size: calc(14px * var(--editor-text-scale, 1));
  line-height: 1;
}

.add-menu-list {
  position: absolute;
  z-index: 20;
  top: calc(100% + 3px);
  right: 0;
  display: flex;
  flex-direction: column;
  min-width: 140px;
  padding: 4px;
  border: 1px solid var(--ed-border-active);
  border-radius: 4px;
  background: var(--ed-surface-3);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
}

.add-menu-choice {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text-soft);
  text-align: left;
  cursor: pointer;
}

.add-menu-choice:hover:not(:disabled) {
  background: var(--ed-surface-4);
}

.add-menu-choice:disabled {
  opacity: 0.45;
  cursor: default;
}

.add-menu-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex: 0 0 16px;
  color: var(--ed-link);
}

.add-menu-icon svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.3;
  stroke-linecap: square;
  stroke-linejoin: miter;
  shape-rendering: crispEdges;
}
</style>
