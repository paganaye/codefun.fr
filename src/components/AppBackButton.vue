<script setup lang="ts">
withDefaults(defineProps<{ label?: string }>(), { label: 'Back' })
defineEmits<{ click: [] }>()
</script>

<template>
  <button
    type="button"
    class="app-back"
    :aria-label="label"
    :title="label"
    @click="$emit('click')"
  >
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M15 5l-7 7 7 7" />
    </svg>
  </button>
</template>

<style scoped>
.app-back {
  display: inline-grid;
  width: 32px;
  height: 32px;
  flex: 0 0 auto;
  place-items: center;
  padding: 0;
  border: 1px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  cursor: pointer;
}

.app-back:hover {
  border-color: var(--ed-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
}

.app-back:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
