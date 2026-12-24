<script setup lang="ts">
import { computed } from 'vue'
import FilterOperationsPanel from '@/components/FilterOperationsPanel.vue'
import type { GameEffectAsset } from '@/game/api'
import type { UsageFilter } from '@/game/codefunPng'

const props = defineProps<{
  modelValue?: UsageFilter[]
  effects: GameEffectAsset[]
}>()

const emit = defineEmits<{
  'update:modelValue': [value: UsageFilter[]]
}>()

const presets = computed(() =>
  props.effects
    .filter((effect) => effect.kind === 'filter')
    .map((effect) => ({ id: effect.id, name: effect.name })),
)
</script>

<template>
  <FilterOperationsPanel
    :model-value="modelValue ?? []"
    :presets="presets"
    @update:model-value="emit('update:modelValue', $event)"
  />
</template>
