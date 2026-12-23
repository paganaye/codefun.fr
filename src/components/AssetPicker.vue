<script setup lang="ts">
import { computed, ref, watch } from 'vue'

export interface AssetPickerItem {
  id: string
  name: string
  kind: 'effect' | 'music' | 'sound' | 'item'
  url?: string
  iconUrl?: string
  volume?: number
  source?: { type: 'file'; file: string } | { type: 'zzfx'; params: number[] } | { type: 'zzfx-sequence'; parts: number[][] }
}

const props = withDefaults(defineProps<{
  open: boolean
  items: AssetPickerItem[]
  title?: string
  help?: string
  filter?: 'all' | 'music' | 'sound' | 'effect' | 'item'
  selectedId?: string
  selectLabel?: string
}>(), {
  title: 'Choose an asset',
  help: 'Le même identifiant marche avec play("...").',
  filter: 'all',
  selectedId: '',
  selectLabel: 'Use',
})

const emit = defineEmits<{
  select: [item: AssetPickerItem]
  preview: [item: AssetPickerItem]
  close: []
}>()

const search = ref('')
const playingId = ref('')

watch(
  () => props.open,
  (open) => {
    if (open) {
      search.value = ''
      playingId.value = ''
    }
  },
)

const filtered = computed(() => {
  const query = search.value.trim().toLowerCase()
  return props.items.filter((item) => {
    if (props.filter !== 'all' && item.kind !== props.filter) return false
    if (!query) return true
    return `${item.name} ${item.id} ${item.kind}`.toLowerCase().includes(query)
  })
})

function preview(item: AssetPickerItem): void {
  playingId.value = item.id
  emit('preview', item)
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="asset-picker-backdrop" @click.self="emit('close')">
      <section class="asset-picker" role="dialog" aria-modal="true" :aria-label="title">
        <header>
          <div>
            <h3>{{ title }}</h3>
            <p>{{ help }}</p>
          </div>
          <button type="button" class="asset-picker-close" aria-label="Close" @click="emit('close')">
            ×
          </button>
        </header>
        <input
          v-model="search"
          class="asset-picker-search"
          type="search"
          placeholder="Filter…"
          aria-label="Filter assets"
        />
        <div class="asset-picker-list">
          <article
            v-for="item in filtered"
            :key="`${item.kind}-${item.id}`"
            class="asset-picker-row"
            :class="{ 'asset-picker-row--selected': item.id === selectedId }"
          >
            <span class="asset-picker-icon" :class="`asset-picker-icon--${item.kind}`">
              <img v-if="item.iconUrl" :src="item.iconUrl" alt="" />
              <template v-else>{{ item.kind === 'effect' ? '✦' : item.kind === 'music' ? '♪' : item.kind === 'item' ? '◆' : '♫' }}</template>
            </span>
            <span class="asset-picker-info">
              <strong>{{ item.name }}</strong>
              <code>{{ item.id }}</code>
            </span>
            <span class="asset-picker-actions">
              <button v-if="item.kind !== 'item'" type="button" class="asset-picker-action" @click="preview(item)">
                {{ playingId === item.id ? '▶' : '▶' }}
              </button>
              <button type="button" class="asset-picker-action asset-picker-action--use" @click="emit('select', item)">
                {{ selectLabel }}
              </button>
            </span>
          </article>
          <p v-if="!filtered.length" class="asset-picker-empty">No asset matches.</p>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.asset-picker-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1400;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(3 6 18 / 78%);
}

.asset-picker {
  display: flex;
  width: min(560px, 100%);
  max-height: min(78vh, 720px);
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 8px;
  background: var(--ed-surface-1);
  box-shadow: 0 18px 60px rgb(0 0 0 / 65%);
}

.asset-picker header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.asset-picker h3 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(16px * var(--editor-text-scale, 1));
}

.asset-picker p {
  margin: 3px 0 0;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.asset-picker-close {
  display: grid;
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  place-items: center;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(20px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.asset-picker-search {
  width: 100%;
  min-height: 38px;
  padding: 0 9px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.asset-picker-list {
  display: flex;
  min-height: 0;
  flex-direction: column;
  gap: 4px;
  overflow-y: auto;
}

.asset-picker-row {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 52px;
  padding: 5px 7px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 5px;
  background: var(--ed-surface-2);
}

.asset-picker-row:hover,
.asset-picker-row--selected {
  border-color: var(--ed-accent);
}

.asset-picker-icon {
  display: grid;
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  place-items: center;
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-size: calc(17px * var(--editor-text-scale, 1));
}

.asset-picker-icon--effect {
  background: var(--ed-surface-4);
}

.asset-picker-icon--item {
  background: #182b4a;
}

.asset-picker-icon img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  image-rendering: pixelated;
}

.asset-picker-info {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.asset-picker-info strong {
  overflow: hidden;
  color: var(--ed-text);
  font-size: calc(13px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.asset-picker-info code {
  overflow: hidden;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.asset-picker-actions {
  display: flex;
  gap: 4px;
}

.asset-picker-action {
  min-height: 28px;
  padding: 0 9px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.asset-picker-action:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.asset-picker-action--use {
  border-color: var(--ed-border-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
}

.asset-picker-empty {
  margin: 10px 0;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-align: center;
}

@media (max-width: 640px) {
  .asset-picker {
    max-height: 88vh;
    padding: 12px;
  }

  .asset-picker-action {
    min-height: 34px;
    padding: 0 11px;
  }
}
</style>
