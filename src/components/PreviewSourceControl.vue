<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import TilePicker, { type PickerOption } from '@/components/TilePicker.vue'
import TileThumb from '@/components/TileThumb.vue'
import type { PreviewAsset, PreviewSourceSelection } from '@/components/previewSource'

const props = defineProps<{
  modelValue: PreviewSourceSelection
  assets: PreviewAsset[]
}>()

const emit = defineEmits<{
  'update:modelValue': [value: PreviewSourceSelection]
}>()

const pickerOpen = ref(false)

const selectedAsset = computed(
  () => props.assets.find((asset) => asset.id === props.modelValue.assetId) ?? null,
)

const assetOptions = computed<PickerOption[]>(() =>
  props.assets.map((asset) => ({
    value: asset.id,
    label: asset.name,
    thumb: {
      url: asset.url,
      w: asset.w,
      h: asset.h,
      anim: asset.anim,
      variants: asset.variants,
    },
  })),
)

function update(patch: Partial<PreviewSourceSelection>): void {
  emit('update:modelValue', { ...props.modelValue, ...patch })
}

function setMode(event: Event): void {
  const mode = (event.target as HTMLSelectElement).value === 'asset' ? 'asset' : 'calibration'
  const firstAsset = props.assets[0]
  update({
    mode,
    assetId: mode === 'asset' ? (props.modelValue.assetId || firstAsset?.id || '') : props.modelValue.assetId,
    variant: mode === 'asset' ? props.modelValue.variant : 0,
  })
}

function chooseAsset(id: string): void {
  update({ mode: 'asset', assetId: id, variant: 0 })
  pickerOpen.value = false
}

watch(
  () => [props.modelValue.mode, props.assets] as const,
  () => {
    if (props.modelValue.mode === 'asset' && !selectedAsset.value) {
      update({ assetId: props.assets[0]?.id ?? '', variant: 0 })
    }
  },
  { immediate: true },
)
</script>

<template>
  <div class="preview-source-control">
    <div class="preview-source-row">
      <label>
        <span>Preview source</span>
        <select :value="modelValue.mode" @change="setMode">
          <option value="calibration">Codefun TV calibration</option>
          <option value="asset">Game asset</option>
        </select>
      </label>
      <button
        v-if="modelValue.mode === 'asset'"
        type="button"
        class="preview-source-asset-button"
        @click="pickerOpen = true"
      >
        <TileThumb
          v-if="selectedAsset"
          :url="selectedAsset.url"
          :w="selectedAsset.w"
          :h="selectedAsset.h"
          :anim="selectedAsset.anim"
          :variants="selectedAsset.variants"
          :variant="modelValue.variant"
          :size="28"
        />
        <span v-else class="preview-source-empty">+</span>
        <span>{{ selectedAsset?.name ?? 'Choose an asset' }}</span>
      </button>
    </div>

    <div
      v-if="modelValue.mode === 'asset' && selectedAsset && selectedAsset.variants > 1"
      class="preview-source-variants"
    >
      <span>Variant</span>
      <div class="preview-source-variant-grid">
        <button
          v-for="index in selectedAsset.variants"
          :key="index"
          type="button"
          class="preview-source-variant"
          :class="{ 'preview-source-variant--selected': modelValue.variant === index - 1 }"
          :title="`Variant ${index}`"
          :aria-label="`Variant ${index}`"
          @click="update({ variant: index - 1 })"
        >
          <TileThumb
            :url="selectedAsset.url"
            :w="selectedAsset.w"
            :h="selectedAsset.h"
            :anim="selectedAsset.anim"
            :variants="selectedAsset.variants"
            :variant="index - 1"
            :size="40"
          />
          <span>{{ index }}</span>
        </button>
      </div>
    </div>

    <TilePicker
      v-if="pickerOpen"
      title="Choose a preview asset"
      :value="modelValue.assetId"
      :options="assetOptions"
      @select="chooseAsset"
      @close="pickerOpen = false"
    />
  </div>
</template>

<style scoped>
.preview-source-control {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preview-source-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 8px;
}

.preview-source-row > label {
  display: flex;
  min-width: 180px;
  flex: 1;
  flex-direction: column;
  gap: 3px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
}

.preview-source-row select,
.preview-source-asset-button {
  min-height: 34px;
  padding: 5px 8px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1));
  font-family: system-ui, sans-serif;
}

.preview-source-asset-button {
  display: flex;
  min-width: 0;
  max-width: 280px;
  align-items: center;
  gap: 8px;
  text-align: left;
  cursor: pointer;
}

.preview-source-asset-button:hover {
  border-color: var(--ed-accent);
}

.preview-source-asset-button > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-source-empty {
  display: grid;
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  place-items: center;
  border: 1px dashed var(--ed-border-control);
  border-radius: 4px;
  color: var(--ed-text-muted);
}

.preview-source-variants {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
}

.preview-source-variant-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.preview-source-variant {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text-muted);
  font-size: calc(9px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.preview-source-variant:hover,
.preview-source-variant--selected {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}
</style>
