<script setup lang="ts">
import ToolbarOverflow from '@/components/ToolbarOverflow'

withDefaults(defineProps<{
  error?: string
  toolsKeepKey?: string | number | null
  toolsMeasureKey?: string
  toolsOverflow?: boolean
}>(), {
  error: '',
  toolsKeepKey: null,
  toolsMeasureKey: '',
  toolsOverflow: true,
})
</script>

<template>
  <header class="editor-toolbar">
    <slot name="leading" />
    <ToolbarOverflow
      v-if="toolsOverflow && $slots.tools"
      :gap="8"
      :keep-key="toolsKeepKey"
      :measure-key="toolsMeasureKey"
    >
      <slot name="tools" />
    </ToolbarOverflow>
    <slot v-else-if="!toolsOverflow" name="tools" />
    <div v-if="error || $slots.end" class="editor-toolbar-tail">
      <span v-if="error" class="editor-error" role="alert">{{ error }}</span>
      <slot name="end" />
    </div>
  </header>
</template>

<style scoped>
.editor-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 5px;
  border: 0;
  border-bottom: 1px solid var(--ed-border);
  border-radius: 0;
  background: var(--ed-surface-2);
}

.editor-toolbar :deep(.toolbar-overflow) {
  flex: 1 1 0;
}

.editor-toolbar-tail {
  display: inline-flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.editor-error {
  color: var(--ed-danger);
  font-size: calc(11px * var(--editor-text-scale, 1));
}
</style>
