<script setup lang="ts">
withDefaults(
  defineProps<{
    modelValue: string
    placeholder?: string
    ariaLabel?: string
    options?: Array<{ id: string; label: string }>
    active?: string
    count?: number
    total?: number
  }>(),
  {
    placeholder: 'Filter…',
    ariaLabel: 'Filter',
    options: () => [],
    active: '',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'update:active': [value: string]
}>()

function onSearch(event: Event): void {
  emit('update:modelValue', (event.target as HTMLInputElement).value)
}
</script>

<template>
  <div class="ui-filter-bar">
    <div class="ui-filter-search-field">
      <input
        class="ui-filter-search"
        type="search"
        :value="modelValue"
        :placeholder="placeholder"
        :aria-label="ariaLabel"
        @input="onSearch"
      />
      <span v-if="total !== undefined" class="ui-filter-count">{{ count ?? 0 }}/{{ total }}</span>
    </div>
    <div v-if="options.length" class="ui-filter-options">
      <button
        v-for="option in options"
        :key="option.id"
        type="button"
        class="ui-filter-button"
        :class="{ 'ui-filter-button--active': option.id === active }"
        @click="emit('update:active', option.id)"
      >
        {{ option.label }}
      </button>
    </div>
  </div>
</template>
