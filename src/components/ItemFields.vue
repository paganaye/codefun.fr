<script setup lang="ts">
import { computed } from 'vue'
import CustomDataEditor from '@/components/CustomDataEditor.vue'
import type { ItemDef } from '@/game/items'
import type { CustomVarDefinition, CustomVarOption } from '@/game/customVars'

const props = defineProps<{
  item: ItemDef
  customVars?: CustomVarDefinition[]
  itemOptions?: CustomVarOption[]
  characterOptions?: CustomVarOption[]
}>()

const emit = defineEmits<{
  change: [key: keyof ItemDef, value: unknown]
}>()

const customContext = computed(() => props.item as unknown as Record<string, unknown>)

function set<K extends keyof ItemDef>(key: K, value: ItemDef[K]): void {
  emit('change', key, value)
}

function onText(key: 'desc', event: Event): void {
  set(key, (event.target as HTMLInputElement | HTMLTextAreaElement).value)
}

function onCategory(category: string | undefined): void {
  set('category', category)
}

function onTags(tags: string[]): void {
  set('tags', tags.length ? tags : undefined)
}

function onCustom(value: Record<string, unknown> | undefined): void {
  set('custom', value)
}
</script>

<template>
  <div class="item-fields">
    <label class="item-field item-field--wide">
      <span>Description</span>
      <textarea :value="item.desc" rows="3" @input="onText('desc', $event)" />
    </label>

    <div class="item-field item-field--wide">
      <CustomDataEditor
        :model-value="item.custom ?? null"
        :definitions="customVars ?? []"
        :context="customContext"
        :item-options="itemOptions ?? []"
        :character-options="characterOptions ?? []"
        :category="item.category"
        :tags="item.tags ?? []"
        @update:model-value="onCustom"
        @update:category="onCategory"
        @update:tags="onTags"
      />
    </div>
  </div>
</template>

<style scoped>
.item-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 9px 10px;
  width: 100%;
}

.item-field {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.item-field--wide {
  grid-column: 1 / -1;
}

.item-field input,
.item-field select,
.item-field textarea {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 5px 7px;
  border: 1px solid var(--ed-border);
  border-radius: 3px;
  background: var(--ed-surface-0);
  color: var(--ed-text);
  font: inherit;
}

.item-field textarea {
  resize: vertical;
}

.item-field input:focus,
.item-field select:focus,
.item-field textarea:focus {
  border-color: var(--ed-border-accent);
  outline: none;
}

.item-check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
  white-space: nowrap;
}
</style>
