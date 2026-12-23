<script setup lang="ts">
import JsonObjectEditor from '@/components/JsonObjectEditor.vue'
import './content.css'

withDefaults(defineProps<{
  modelValue?: Record<string, unknown> | null
  label?: string
}>(), {
  modelValue: null,
  label: 'Variables',
})

const emit = defineEmits<{
  'update:modelValue': [value: Record<string, unknown> | undefined]
}>()
</script>

<template>
  <JsonObjectEditor
    :model-value="modelValue"
    :label="label"
    @update:model-value="emit('update:modelValue', $event)"
  />
</template>
