<script setup lang="ts">
import { computed } from 'vue'
import { TILE_OFFSET_MAX, TILE_OFFSET_MIN } from '@/AppConsts'
import type { FlipMode, TileOffset } from '@/game/GameMap'
import TileThumb from '@/components/TileThumb.vue'
import './content.css'

export interface ContentAsset {
  id: string
  name: string
  url: string
  w: number
  h: number
  anim: number
  variants: number
}

const props = withDefaults(defineProps<{
  asset?: ContentAsset | null
  assetLabel?: string
  variant?: number
  tint?: string | null
  flip?: FlipMode | null
  offset?: TileOffset
  showPicker?: boolean
  allowNone?: boolean
  showVariant?: boolean
  showTint?: boolean
  showMirror?: boolean
  showOffset?: boolean
  showEditAsset?: boolean
}>(), {
  asset: null,
  assetLabel: '',
  variant: 0,
  tint: null,
  flip: null,
  offset: () => ({}),
  showPicker: false,
  allowNone: false,
  showVariant: true,
  showTint: true,
  showMirror: true,
  showOffset: true,
  showEditAsset: false,
})

const emit = defineEmits<{
  'update:variant': [variant: number]
  'update:tint': [tint: string | null]
  'update:flip': [flip: FlipMode | null]
  'update:offset': [offset: TileOffset | null]
  pick: []
  none: []
  editAsset: [id: string]
}>()

const OFFSET_AXES = ['x', 'y', 'z'] as const

const variantIndexes = computed(() =>
  Array.from({ length: Math.max(1, props.asset?.variants ?? 1) }, (_, index) => index),
)
const label = computed(() => props.assetLabel || props.asset?.name || 'Choose...')

function chooseVariant(variant: number): void {
  emit('update:variant', variant)
}

function onTint(event: Event): void {
  emit('update:tint', (event.target as HTMLInputElement).value)
}

function clearTint(): void {
  emit('update:tint', null)
}

function toggleFlip(axis: 'x' | 'y'): void {
  const current = props.flip ?? ''
  const has = current.includes(axis)
  const next = has ? current.replace(axis, '') : `${current}${axis}`
  const normalized = next === 'xy' || next === 'yx' ? 'xy' : next === 'x' || next === 'y' ? next : null
  emit('update:flip', normalized)
}

function onOffset(axis: 'x' | 'y' | 'z', event: Event): void {
  const input = event.target as HTMLInputElement
  const raw = Number(input.value)
  if (!Number.isFinite(raw)) {
    input.value = String(props.offset?.[axis] ?? 0)
    return
  }
  const value = Math.min(Math.max(Math.round(raw), TILE_OFFSET_MIN), TILE_OFFSET_MAX)
  const next = {
    x: props.offset?.x ?? 0,
    y: props.offset?.y ?? 0,
    z: props.offset?.z ?? 0,
    [axis]: value,
  }
  const clean: TileOffset = {}
  if (next.x) clean.x = next.x
  if (next.y) clean.y = next.y
  if (next.z) clean.z = next.z
  emit('update:offset', Object.keys(clean).length ? clean : null)
}
</script>

<template>
  <div class="content-asset">
    <div v-if="showPicker || allowNone" class="content-asset-picker-row">
      <button
        v-if="showPicker"
        type="button"
        class="content-asset-picker"
        @click="emit('pick')"
      >
        <TileThumb
          v-if="asset"
          :url="asset.url"
          :w="asset.w"
          :h="asset.h"
          :anim="Math.max(1, asset.anim)"
          :variants="Math.max(1, asset.variants)"
          :variant="variant"
          :size="28"
        />
        <span class="content-asset-picker-name">{{ label }}</span>
        <span class="content-asset-picker-caret">▾</span>
      </button>
      <button
        v-if="allowNone"
        type="button"
        class="content-inline-button"
        @click="emit('none')"
      >
        None
      </button>
    </div>

    <template v-if="asset">
      <div v-if="showVariant && asset.variants > 1" class="content-form-row">
        <span class="content-form-label">Variant</span>
        <div class="content-variant-strip">
          <button
            v-for="index in variantIndexes"
            :key="index"
            type="button"
            class="content-variant"
            :class="{ 'content-variant--active': variant === index }"
            :title="`Variant ${index + 1}`"
            @click="chooseVariant(index)"
          >
            <TileThumb
              :url="asset.url"
              :w="asset.w"
              :h="asset.h"
              :anim="Math.max(1, asset.anim)"
              :variants="Math.max(1, asset.variants)"
              :variant="index"
              :size="28"
            />
          </button>
        </div>
      </div>

      <div v-if="showTint" class="content-form-row">
        <span class="content-form-label">Tint</span>
        <div class="content-inline">
          <input
            class="content-color"
            type="color"
            :value="tint || '#ffffff'"
            @input="onTint"
          />
          <button
            v-if="tint"
            type="button"
            class="content-inline-button"
            @click="clearTint"
          >
            Clear
          </button>
        </div>
      </div>

      <div v-if="showMirror" class="content-form-row">
        <span class="content-form-label">Mirror</span>
        <div class="content-inline content-inline--checks">
          <label class="content-check">
            <input
              type="checkbox"
              :checked="(flip ?? '').includes('x')"
              @change="toggleFlip('x')"
            />
            Flip X
          </label>
          <label class="content-check">
            <input
              type="checkbox"
              :checked="(flip ?? '').includes('y')"
              @change="toggleFlip('y')"
            />
            Flip Y
          </label>
        </div>
      </div>

      <div v-if="showOffset" class="content-form-row">
        <span class="content-form-label">Offset</span>
        <div class="content-inline content-offset-fields">
          <label v-for="axis in OFFSET_AXES" :key="axis" class="content-offset-field">
            <span>{{ axis }}</span>
            <input
              type="number"
              :min="TILE_OFFSET_MIN"
              :max="TILE_OFFSET_MAX"
              step="1"
              :value="offset?.[axis] ?? 0"
              @input="onOffset(axis, $event)"
            />
          </label>
        </div>
      </div>

      <div v-if="showEditAsset" class="content-edit-row">
        <button
          type="button"
          class="content-inline-button"
          @click="emit('editAsset', asset.id)"
        >
          <svg class="content-inline-icon" viewBox="0 0 16 16" aria-hidden="true">
            <path d="m3 11-1 3 3-1 8-8-2-2-8 8Z" />
            <path d="m10 4 2 2" />
          </svg>
          Edit asset
        </button>
      </div>
    </template>
    <p v-else-if="showPicker" class="content-asset-empty">No asset selected.</p>
  </div>
</template>
