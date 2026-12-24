<script setup lang="ts">
import type { ImageColors } from '@/game/imageColors'

withDefaults(
  defineProps<{
    label: string
    eyebrow?: string
    subtitle?: string
    selected?: boolean
    deletable?: boolean
    deleteTitle?: string
    deleteLabel?: string
    iconTint?: ImageColors
  }>(),
  {
    eyebrow: '',
    subtitle: '',
    selected: false,
    deletable: false,
    deleteTitle: 'Delete',
    deleteLabel: 'Delete',
    iconTint: undefined,
  },
)

const emit = defineEmits<{
  select: []
  delete: []
}>()
</script>

<template>
  <article
    class="ui-list-entry ui-list-card ui-list-card--interactive"
    :class="{ 'ui-list-card--selected': selected }"
  >
    <button
      type="button"
      class="ui-list-entry-main"
      :aria-pressed="selected"
      @click="emit('select')"
    >
      <span
        class="ui-list-entry-icon"
        :style="
          iconTint
            ? { background: iconTint.background, borderColor: iconTint.border }
            : undefined
        "
      >
        <slot name="icon" />
      </span>
      <span class="ui-list-entry-text">
        <small v-if="eyebrow" class="ui-list-entry-eyebrow">{{ eyebrow }}</small>
        <strong>{{ label }}</strong>
        <small v-if="subtitle">{{ subtitle }}</small>
      </span>
      <slot name="meta" />
      <slot name="preview" />
    </button>
    <slot name="actions" />
    <button
      v-if="deletable"
      type="button"
      class="ui-close ui-close--row"
      :title="deleteTitle"
      :aria-label="deleteLabel"
      @click.stop="emit('delete')"
    >
      ×
    </button>
  </article>
</template>

<style scoped>
.ui-list-entry {
  display: flex;
  min-height: 54px;
  align-items: center;
  gap: 9px;
  padding: var(--editor-layout-card-padding, 8px 10px);
}

.ui-list-entry-main {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  align-items: center;
  gap: 9px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.ui-list-entry-icon {
  display: grid;
  width: var(--editor-list-icon-box, 45px);
  height: var(--editor-list-icon-box, 45px);
  flex: 0 0 var(--editor-list-icon-box, 45px);
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1));
  font-weight: 700;
}

.ui-list-entry-icon :deep(img) {
  width: 100%;
  height: 100%;
  object-fit: contain;
  image-rendering: pixelated;
}

.ui-list-entry-icon :deep(svg) {
  width: var(--editor-icon-size, 20px);
  height: var(--editor-icon-size, 20px);
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ui-list-entry-text {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
}

.ui-list-entry-eyebrow {
  color: var(--ed-text-muted);
  font-size: calc(9px * var(--editor-text-scale, 1));
  font-weight: 600;
  letter-spacing: 0.05em;
  line-height: 1;
}

.ui-list-entry-text strong {
  overflow: hidden;
  color: var(--ed-accent);
  font-size: calc(13px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ui-list-entry-text small {
  overflow: hidden;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
