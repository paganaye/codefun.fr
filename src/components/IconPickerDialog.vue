<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import UsageThumb from '@/components/UsageThumb.vue'
import ToolbarOverflow from '@/components/ToolbarOverflow'
import { formatIconRef, parseIconRef, type IconAsset } from '@/game/iconRef'

const props = withDefaults(
  defineProps<{
    open: boolean
    modelValue?: string
    assets: IconAsset[]
    fallbackId?: string
    title?: string
  }>(),
  {
    modelValue: '',
    fallbackId: '',
    title: 'Choose an icon',
  },
)

const emit = defineEmits<{
  select: [icon: string | undefined, variant: number]
  close: []
}>()

interface IconOption {
  key: string
  asset: IconAsset
  variant: number
}

const search = ref('')

const options = computed<IconOption[]>(() => {
  const query = search.value.trim().toLowerCase()
  return props.assets.flatMap((asset) => {
    if (query && !`${asset.name} ${asset.id}`.toLowerCase().includes(query)) return []
    return asset.iconVariants.map((variant) => ({
      key: formatIconRef(asset.id, variant),
      asset,
      variant,
    }))
  })
})

const selected = computed(() => parseIconRef(props.modelValue ?? ''))
const assetCount = computed(() => props.assets.length)

function choose(option: IconOption): void {
  emit('select', option.asset.id, option.variant)
}

function useFallback(): void {
  emit('select', undefined, 0)
}

function isActive(option: IconOption): boolean {
  return option.asset.id === selected.value.id && option.variant === selected.value.variant
}

watch(
  () => props.open,
  (open) => {
    if (open) search.value = ''
  },
)
</script>

<template>
  <div v-if="open" class="icon-picker-backdrop" @click.self="emit('close')">
    <section class="icon-picker" role="dialog" aria-modal="true" :aria-label="title">
      <header class="icon-picker-head">
        <div>
          <h3>{{ title }}</h3>
          <p>{{ assetCount }} assets · {{ options.length }} icons</p>
        </div>
        <button type="button" class="icon-picker-close" aria-label="Close" @click="emit('close')">×</button>
      </header>

      <div class="icon-picker-toolbar">
        <ToolbarOverflow :gap="8" :measure-key="fallbackId">
        <input
          v-model="search"
          class="icon-picker-search"
          type="search"
          placeholder="Filter by name or id…"
          aria-label="Filter icons"
        />
        <button
          type="button"
          class="ui-button icon-picker-fallback"
          :class="{ 'icon-picker-fallback--active': !modelValue }"
          @click="useFallback"
        >
          Use item id
          <code v-if="fallbackId">{{ fallbackId }}</code>
        </button>
        </ToolbarOverflow>
      </div>

      <div v-if="options.length" class="icon-picker-grid">
        <button
          v-for="option in options"
          :key="option.key"
          type="button"
          class="icon-picker-card"
          :class="{ 'icon-picker-card--active': isActive(option) }"
          :title="option.key"
          @click="choose(option)"
        >
          <UsageThumb
            :url="option.asset.url"
            :w="option.asset.w"
            :h="option.asset.h"
            :anim="option.asset.anim"
            :variants="option.asset.variants"
            :variant="option.variant"
            :size="48"
            :ops="option.asset.ops ?? []"
          />
          <code>{{ option.asset.name }}</code>
          <small v-if="option.asset.variants > 1">v{{ option.variant + 1 }}</small>
        </button>
      </div>
      <p v-else class="icon-picker-empty">No icon matches this filter.</p>
    </section>
  </div>
</template>

<style scoped>
.icon-picker-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1500;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(3 6 18 / 78%);
}

.icon-picker {
  display: flex;
  width: min(860px, 100%);
  max-height: min(82vh, 720px);
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 8px;
  background: var(--ed-surface-1);
  box-shadow: 0 18px 60px rgb(0 0 0 / 65%);
}

.icon-picker-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.icon-picker-head h3 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(17px * var(--editor-text-scale, 1));
}

.icon-picker-head p {
  margin: 2px 0 0;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.icon-picker-close {
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(20px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.icon-picker-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.icon-picker-search {
  min-width: min(280px, 100%);
  flex: 1;
  padding: 6px 8px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-0);
  color: var(--ed-text);
  font: inherit;
}

.icon-picker-search:focus {
  border-color: var(--ed-border-accent);
  outline: none;
}

.icon-picker-fallback code {
  margin-left: 5px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.icon-picker-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
  gap: 6px;
  overflow-y: auto;
  padding: 2px;
}

.icon-picker-card {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 4px;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-1);
  cursor: pointer;
}

.icon-picker-card:hover,
.icon-picker-card--active {
  border-color: var(--ed-accent);
  background: var(--ed-surface-3);
}

.icon-picker-card code {
  overflow: hidden;
  max-width: 100%;
  color: var(--ed-text-muted);
  font-size: calc(9px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.icon-picker-card small {
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
}

.icon-picker-empty {
  margin: 0;
  padding: 18px;
  color: var(--ed-text-muted);
  text-align: center;
}
</style>
