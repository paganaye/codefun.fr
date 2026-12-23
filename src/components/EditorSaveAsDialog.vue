<script setup lang="ts">
import EditorDialog from '@/components/EditorDialog.vue'

withDefaults(defineProps<{
  open: boolean
  modelValue: string
  title?: string
  ariaLabel?: string
  fieldLabel?: string
  confirmLabel?: string
}>(), {
  title: 'Duplicate',
  ariaLabel: 'Duplicate',
  fieldLabel: 'New name',
  confirmLabel: 'Duplicate',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  cancel: []
  confirm: []
}>()

function onInput(event: Event): void {
  emit('update:modelValue', (event.target as HTMLInputElement).value)
}
</script>

<template>
  <EditorDialog
    :open="open"
    :title="title"
    :aria-label="ariaLabel"
    :confirm-label="confirmLabel"
    @cancel="emit('cancel')"
    @confirm="emit('confirm')"
  >
    <label class="editor-save-as-field">
      {{ fieldLabel }}
      <input
        :value="modelValue"
        type="text"
        maxlength="80"
        @input="onInput"
        @keydown.enter.prevent="emit('confirm')"
      />
    </label>
  </EditorDialog>
</template>

<style scoped>
.editor-save-as-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.editor-save-as-field input {
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}
</style>
