<script setup lang="ts">
withDefaults(defineProps<{
  open: boolean
  title: string
  ariaLabel?: string
  cancelLabel?: string
  confirmLabel?: string
  confirmDisabled?: boolean
}>(), {
  ariaLabel: '',
  cancelLabel: 'Cancel',
  confirmLabel: '',
  confirmDisabled: false,
})

const emit = defineEmits<{
  cancel: []
  confirm: []
}>()
</script>

<template>
  <div v-if="open" class="editor-dialog-backdrop" @click.self="emit('cancel')">
    <section
      class="editor-dialog"
      role="dialog"
      aria-modal="true"
      :aria-label="ariaLabel || title"
    >
      <strong>{{ title }}</strong>
      <slot />
      <div class="editor-dialog-actions">
        <button v-if="cancelLabel" type="button" @click="emit('cancel')">
          {{ cancelLabel }}
        </button>
        <button v-if="confirmLabel" type="button" :disabled="confirmDisabled" @click="emit('confirm')">
          {{ confirmLabel }}
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.editor-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1400;
  display: grid;
  place-items: center;
  background: rgb(3 6 18 / 72%);
}

.editor-dialog {
  display: flex;
  width: min(420px, calc(100vw - 32px));
  max-height: min(78vh, 620px);
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-3);
  box-shadow: 0 18px 48px rgb(0 0 0 / 55%);
}

.editor-dialog > strong {
  color: var(--ed-accent);
  font-size: calc(14px * var(--editor-text-scale, 1));
}

.editor-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.editor-dialog-actions button:disabled {
  opacity: 0.55;
  cursor: default;
}

.editor-dialog-actions button {
  padding: 6px 12px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}
</style>
