<script setup lang="ts">
import './content.css'

withDefaults(defineProps<{
  side: 'e' | 'w'
  value?: boolean
  size?: number
}>(), {
  value: true,
  size: 26,
})
</script>

<template>
  <svg
    class="content-wall-icon"
    :width="size"
    :height="size"
    viewBox="0 0 26 26"
    aria-hidden="true"
  >
    <!-- Three neutral sides, then the selected side in yellow when enabled. -->
    <path
      v-if="side === 'w'"
      class="content-wall-base"
      d="M3 3h20v20H3"
    />
    <path
      v-else
      class="content-wall-base"
      d="M23 3H3v20h20"
    />
    <path
      v-if="value && side === 'w'"
      class="content-wall-active"
      d="M3 23V3"
    />
    <path
      v-if="value && side === 'e'"
      class="content-wall-active"
      d="M23 23V3"
    />
  </svg>
</template>
