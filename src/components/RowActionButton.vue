<script setup lang="ts">
withDefaults(defineProps<{
  title?: string
  ariaLabel?: string
  danger?: boolean
  test?: boolean
  disabled?: boolean
}>(), {
  title: '',
  ariaLabel: '',
  danger: false,
  test: false,
  disabled: false,
})
</script>

<template>
  <button
    type="button"
    class="row-action"
    :class="{ 'row-action--danger': danger, 'row-action--test': test }"
    :title="title || undefined"
    :aria-label="ariaLabel || title || undefined"
    :disabled="disabled"
  >
    <slot />
  </button>
</template>

<style scoped>
.row-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-link);
  line-height: 1;
  cursor: pointer;
}

.row-action:hover:not(:disabled) {
  background: var(--ed-surface-3);
  color: var(--ed-text);
}

.row-action--danger {
  color: var(--ed-danger-soft);
  font-size: calc(16px * var(--editor-text-scale, 1));
}

.row-action--danger:hover:not(:disabled) {
  background: var(--ed-danger-bg);
  color: var(--ed-danger-soft);
}

.row-action--test {
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.row-action--test:hover:not(:disabled) {
  background: var(--ed-border);
  color: var(--ed-accent-soft);
}

.row-action:disabled {
  opacity: 0.35;
  cursor: default;
}
</style>
