<script setup lang="ts">
import UiBarButton from '@/components/UiBarButton.vue'

withDefaults(
  defineProps<{
    paused: boolean
    pausedLine?: number | null
    fullscreen?: boolean
    floating?: boolean
  }>(),
  {
    pausedLine: null,
    fullscreen: false,
    floating: false,
  },
)

const emit = defineEmits<{
  resume: []
  stepIn: []
  stepOver: []
  stop: []
  toggleFullscreen: []
}>()
</script>

<template>
  <div
    class="game-debug-bar"
    :class="{ 'game-debug-bar--floating': floating }"
    @pointerdown.stop
  >
    <span class="game-debug-bar-status">
      {{ paused ? (pausedLine != null ? `Paused line ${pausedLine}` : 'Paused') : 'Debug' }}
    </span>
    <UiBarButton label="Continue" :disabled="!paused" @click="emit('resume')">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M8 5l11 7-11 7z" />
      </svg>
    </UiBarButton>
    <UiBarButton label="Step in" :disabled="!paused" @click="emit('stepIn')">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 4v10" />
        <path d="M8 10l4 4 4-4" />
        <path d="M5 20h14" />
      </svg>
    </UiBarButton>
    <UiBarButton label="Step over" :disabled="!paused" @click="emit('stepOver')">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 16c0-6 4-9 9-9h4" />
        <path d="M15 4l3 3-3 3" />
        <circle cx="8" cy="17" r="2" />
      </svg>
    </UiBarButton>
    <UiBarButton label="Stop" :disabled="!paused" @click="emit('stop')">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="6" y="6" width="12" height="12" />
      </svg>
    </UiBarButton>
    <UiBarButton
      :label="fullscreen ? 'Show code' : 'Fullscreen'"
      :title="fullscreen ? 'Return to the code' : 'Hide the code and fill the page with the game'"
      @click="emit('toggleFullscreen')"
    >
      <svg v-if="fullscreen" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="1" />
        <path d="M3 8h18" />
      </svg>
      <svg v-else viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9V4h5" />
        <path d="M20 9V4h-5" />
        <path d="M4 15v5h5" />
        <path d="M20 15v5h-5" />
      </svg>
    </UiBarButton>
  </div>
</template>

<style scoped>
.game-debug-bar {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  border: 1px solid var(--ed-accent);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-accent-soft);
  font-family: system-ui, sans-serif;
  font-size: calc(10px * var(--editor-text-scale, 1));
  white-space: nowrap;
}

.game-debug-bar-status {
  padding: 0 3px;
}

.game-debug-bar--floating {
  position: fixed;
  right: 12px;
  bottom: 12px;
  z-index: 100;
  background: rgba(11, 16, 48, 0.9);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
}

.game-debug-bar :deep(.ui-bar-button) {
  min-height: 24px;
  padding: 0 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1));
}
</style>
