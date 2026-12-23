<script setup lang="ts">
import WallSideIcon from './WallSideIcon.vue'
import './content.css'

let nextWallRadioId = 0

const props = withDefaults(defineProps<{
  side: 'e' | 'w'
  modelValue?: boolean
}>(), {
  modelValue: true,
})

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const name = `brush-wall-side-${++nextWallRadioId}`
</script>

<template>
  <div class="content-wall-options" role="radiogroup">
    <label class="content-wall-option">
      <input
        type="radio"
        :name="name"
        :checked="modelValue !== false"
        @change="emit('update:modelValue', true)"
      />
      <WallSideIcon
        :side="props.side"
        :value="true"
        :size="26"
      />
      <span>Wall</span>
    </label>
    <label class="content-wall-option">
      <input
        type="radio"
        :name="name"
        :checked="modelValue === false"
        @change="emit('update:modelValue', false)"
      />
      <WallSideIcon
        :side="props.side"
        :value="false"
        :size="26"
      />
      <span>None</span>
    </label>
  </div>
</template>
