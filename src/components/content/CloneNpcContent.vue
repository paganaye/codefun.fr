<script setup lang="ts">
import NpcContent from '@/components/content/NpcContent.vue'
import type { Npc } from '@/game/npcs'
import type { PaintCloneLayerState } from '@/game/paint'
import type {
  ScriptCompletionAsset,
  ScriptInsertFunction,
  ScriptInsertVariable,
} from '@/components/scriptEditor'

defineProps<{
  npc: PaintCloneLayerState
  npcs: Npc[]
  assets: ScriptCompletionAsset[]
  variables?: ScriptInsertVariable[]
  functions?: ScriptInsertFunction[]
}>()

const emit = defineEmits<{
  'update:npcId': [characterId: string]
  'update:field': [change: { field: 'hostile' | 'action' | 'engage' | 'interact' | 'movement'; value: unknown }]
}>()
</script>

<template>
  <NpcContent
    :npc-id="npc.npcId ?? ''"
    :npcs="npcs"
    show-type-picker
    :hostile="npc.hostile"
    :action="npc.action"
    :engage="npc.engage"
    :interact="npc.interact"
    :movement="npc.movement"
    :assets="assets"
    :variables="variables"
    :functions="functions"
    @update:npc-id="emit('update:npcId', $event)"
    @update:hostile="emit('update:field', { field: 'hostile', value: $event })"
    @update:action="emit('update:field', { field: 'action', value: $event })"
    @update:engage="emit('update:field', { field: 'engage', value: $event })"
    @update:interact="emit('update:field', { field: 'interact', value: $event })"
    @update:movement="emit('update:field', { field: 'movement', value: $event })"
  />
</template>
