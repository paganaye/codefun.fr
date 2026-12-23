<script setup lang="ts">
withDefaults(
  defineProps<{
    label?: string
    active?: boolean
    semiActive?: boolean
    disabled?: boolean
    pressed?: boolean | 'mixed'
    title?: string
    ariaLabel?: string
  }>(),
  {
    label: '',
    active: false,
    semiActive: false,
    disabled: false,
    pressed: undefined,
    title: undefined,
    ariaLabel: undefined,
  },
)

const emit = defineEmits<{
  click: [event: MouseEvent]
}>()
</script>

<template>
  <button
    type="button"
    class="ui-bar-button"
    :class="{
      'ui-bar-button--labeled': label,
      'ui-bar-button--active': active,
      'ui-bar-button--semi-active': semiActive,
    }"
    :disabled="disabled"
    :title="title ?? label"
    :aria-label="ariaLabel ?? label"
    :aria-pressed="pressed"
    @click="emit('click', $event)"
  >
    <slot />
    <span v-if="label" class="ui-bar-label">{{ label }}</span>
  </button>
</template>
