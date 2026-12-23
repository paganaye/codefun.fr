<script setup lang="ts">
import ScriptSource from '@/components/ScriptSource.vue'
import type {
  ScriptAssetAction,
  ScriptAssetReplace,
  ScriptCompletionAsset,
  ScriptInsertFunction,
  ScriptInsertVariable,
  ScriptStringRef,
} from '@/components/scriptEditor'
import './content.css'

withDefaults(defineProps<{
  value: string
  assets?: ScriptCompletionAsset[]
  placeholder?: string
  variables?: ScriptInsertVariable[]
  functions?: ScriptInsertFunction[]
}>(), {
  assets: () => [],
  placeholder: '',
  variables: undefined,
  functions: undefined,
})

const emit = defineEmits<{
  change: [code: string]
  assetAction: [action: ScriptAssetAction, ref: ScriptStringRef, replace: ScriptAssetReplace]
  itemAction: [ref: ScriptStringRef, replace: ScriptAssetReplace]
}>()
</script>

<template>
  <ScriptSource
    :value="value"
    :assets="assets"
    :placeholder="placeholder"
    :variables="variables"
    :functions="functions"
    @change="emit('change', $event)"
    @asset-action="(action, ref, replace) => emit('assetAction', action, ref, replace)"
    @item-action="(ref, replace) => emit('itemAction', ref, replace)"
  />
</template>
