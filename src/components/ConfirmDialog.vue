<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'

const props = withDefaults(defineProps<{
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  discardLabel?: string
  danger?: boolean
  hideCancel?: boolean
}>(), {
  confirmLabel: 'Confirmer',
  cancelLabel: 'Annuler',
  discardLabel: '',
  danger: false,
  hideCancel: false,
})

const emit = defineEmits<{ confirm: []; cancel: []; discard: [] }>()

function onKeydown(event: KeyboardEvent): void {
  if (!props.open) return
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('cancel')
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) window.addEventListener('keydown', onKeydown)
    else window.removeEventListener('keydown', onKeydown)
  },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="confirm-backdrop" @click.self="emit('cancel')">
      <section class="confirm-dialog" role="alertdialog" aria-modal="true">
        <h3>{{ title }}</h3>
        <p>{{ message }}</p>
        <footer>
          <button v-if="!hideCancel" type="button" class="confirm-cancel" @click="emit('cancel')">
            {{ cancelLabel }}
          </button>
          <button
            v-if="discardLabel"
            type="button"
            class="confirm-discard"
            @click="emit('discard')"
          >
            {{ discardLabel }}
          </button>
          <button
            type="button"
            class="confirm-ok"
            :class="{ 'confirm-ok--danger': danger }"
            @click="emit('confirm')"
          >
            {{ confirmLabel }}
          </button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.confirm-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1500;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(3 6 18 / 78%);
}

.confirm-dialog {
  width: min(420px, 100%);
  padding: 16px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 8px;
  background: var(--ed-surface-1);
  box-shadow: 0 18px 60px rgb(0 0 0 / 65%);
}

.confirm-dialog h3 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(17px * var(--editor-text-scale, 1));
}

.confirm-dialog p {
  margin: 8px 0 16px;
  color: var(--ed-text-soft);
  font-size: calc(13px * var(--editor-text-scale, 1));
  line-height: 1.45;
}

.confirm-dialog footer {
  display: flex;
  justify-content: flex-end;
  gap: 7px;
}

.confirm-dialog button {
  min-height: 36px;
  padding: 0 14px;
  border-radius: 5px;
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.confirm-cancel {
  border: 1px solid var(--ed-border-control);
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
}

.confirm-ok {
  border: 1px solid var(--ed-border-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-weight: 700;
}

.confirm-ok--danger,
.confirm-discard {
  border: 1px solid var(--ed-danger-border);
  background: var(--ed-danger-bg);
  color: var(--ed-danger-soft);
}
</style>
