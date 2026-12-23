<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { ScriptOpenOption } from '@/components/scriptEditor'
import { vPopupAnchor } from '@/composables/popupAnchor'

const props = defineProps<{
  options: ScriptOpenOption[]
  label?: string
  ariaLabel?: string
}>()

const emit = defineEmits<{ open: [id: string] }>()
const menuRef = ref<HTMLDetailsElement | null>(null)

const groups = computed(() => {
  const map = new Map<string, ScriptOpenOption[]>()
  for (const option of props.options) {
    const key = option.group ?? ''
    const items = map.get(key) ?? []
    items.push({
      id: option.id,
      label: option.label,
      disabled: option.disabled,
      iconPaths: option.iconPaths,
      secondaryAction: option.secondaryAction,
    })
    map.set(key, items)
  }
  return [...map.entries()].map(([label, items]) => ({ label, items }))
})

function choose(id: string): void {
  if (menuRef.value) menuRef.value.open = false
  emit('open', id)
}

function closeOnOutsideClick(event: PointerEvent): void {
  if (!(event.target instanceof Node)) return
  if (menuRef.value && !menuRef.value.contains(event.target)) {
    menuRef.value.open = false
  }
}

onMounted(() => document.addEventListener('pointerdown', closeOnOutsideClick))
onBeforeUnmount(() => document.removeEventListener('pointerdown', closeOnOutsideClick))
</script>

<template>
  <details ref="menuRef" class="script-open-menu">
    <summary class="script-open-trigger">
      <span>{{ label ?? 'Open' }}</span>
      <span class="script-open-caret" aria-hidden="true">▾</span>
    </summary>
    <div
      class="script-open-popover"
      v-popup-anchor
      role="menu"
      :aria-label="ariaLabel ?? 'Open script'"
    >
      <div
        v-for="group in groups"
        :key="group.label || 'scripts'"
        class="script-open-group"
      >
        <div v-if="group.label" class="script-open-group-label">{{ group.label }}</div>
        <div
          v-for="option in group.items"
          :key="option.id"
          class="script-open-row"
        >
          <button
            type="button"
            class="script-open-option"
            :class="{ 'script-open-option--disabled': option.disabled }"
            role="menuitem"
            :disabled="option.disabled"
            @click="choose(option.id)"
          >
            <svg
              v-if="option.iconPaths?.length"
              class="script-open-icon"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                v-for="(path, index) in option.iconPaths"
                :key="index"
                :d="path"
              />
            </svg>
            <span>{{ option.label }}</span>
          </button>
          <button
            v-if="option.secondaryAction"
            type="button"
            class="script-open-secondary"
            :title="option.secondaryAction.title"
            :aria-label="option.secondaryAction.title"
            @click="choose(option.secondaryAction.id)"
          >
            <svg
              v-if="option.secondaryAction.iconPaths?.length"
              class="script-open-icon"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                v-for="(path, index) in option.secondaryAction.iconPaths"
                :key="index"
                :d="path"
              />
            </svg>
          </button>
        </div>
      </div>
    </div>
  </details>
</template>

<style scoped>
.script-open-menu {
  position: relative;
}

.script-open-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 7px;
  min-height: 24px;
  max-width: 120px;
  padding: 0 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  list-style: none;
  cursor: pointer;
}

.script-open-trigger::-webkit-details-marker {
  display: none;
}

.script-open-trigger:hover,
.script-open-trigger:focus-visible,
.script-open-menu[open] .script-open-trigger {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  outline: none;
}

.script-open-caret {
  font-size: calc(9px * var(--editor-text-scale, 1));
  opacity: 0.7;
}

.script-open-popover {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 60;
  min-width: 190px;
  max-height: 320px;
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-3);
  box-shadow: 0 8px 20px rgb(0 0 0 / 45%);
}

.script-open-group + .script-open-group {
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px solid var(--ed-border);
}

.script-open-group-label {
  padding: 3px 7px 2px;
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.script-open-row {
  display: flex;
  align-items: center;
  gap: 2px;
}

.script-open-option {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: center;
  gap: 7px;
  overflow: hidden;
  padding: 4px 7px;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.script-open-icon {
  width: 14px;
  height: 14px;
  flex: 0 0 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.script-open-secondary {
  display: grid;
  width: 26px;
  height: 24px;
  flex: 0 0 26px;
  place-items: center;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text-muted);
  cursor: pointer;
}

.script-open-secondary:hover,
.script-open-secondary:focus-visible {
  border-color: var(--ed-border-control);
  background: var(--ed-border);
  color: var(--ed-accent);
  outline: none;
}

.script-open-option:hover:not(:disabled),
.script-open-option:focus-visible:not(:disabled) {
  background: var(--ed-border);
  color: var(--ed-accent);
  outline: none;
}

.script-open-option:disabled {
  color: var(--ed-text-faint);
  cursor: default;
}
</style>
