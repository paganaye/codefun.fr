<script setup lang="ts">
import type {
  ScriptAssetAction,
  ScriptAssetReplace,
  ScriptCompletionAsset,
  ScriptInsertFunction,
  ScriptInsertVariable,
  ScriptStringRef,
} from '@/components/scriptEditor'
import ScriptContent from './ScriptContent.vue'
import './content.css'

export interface NpcChoice {
  id: string
  name: string
  kind?: string
}

const props = withDefaults(defineProps<{
  npcId?: string
  npcs?: NpcChoice[]
  showTypePicker?: boolean
  hostile?: boolean
  action?: string
  engage?: number
  interact?: string
  movement?: string
  assets?: ScriptCompletionAsset[]
  variables?: ScriptInsertVariable[]
  functions?: ScriptInsertFunction[]
}>(), {
  npcId: '',
  npcs: () => [],
  showTypePicker: false,
  hostile: undefined,
  action: undefined,
  engage: undefined,
  interact: undefined,
  movement: undefined,
  assets: () => [],
  variables: undefined,
  functions: undefined,
})

const emit = defineEmits<{
  'update:npcId': [id: string]
  'update:hostile': [hostile: boolean]
  'update:action': [action: string]
  'update:engage': [engage: number]
  'update:interact': [code: string]
  'update:movement': [code: string]
  assetAction: [action: ScriptAssetAction, ref: ScriptStringRef, replace: ScriptAssetReplace]
  itemAction: [ref: ScriptStringRef, replace: ScriptAssetReplace]
}>()

function onAction(event: Event): void {
  emit('update:action', (event.target as HTMLInputElement).value.slice(0, 40))
}

function onEngage(event: Event): void {
  const raw = Number((event.target as HTMLInputElement).value)
  if (!Number.isFinite(raw)) return
  emit('update:engage', Math.max(0, Math.min(20, Math.round(raw))))
}
</script>

<template>
  <div class="content-npc">
    <label v-if="showTypePicker" class="content-form-row">
      <span class="content-form-label">NPC</span>
      <select
        class="content-input"
        :value="npcId"
        @change="emit('update:npcId', ($event.target as HTMLSelectElement).value)"
      >
        <option value="">None</option>
        <option v-for="npc in npcs" :key="npc.id" :value="npc.id">
          {{ npc.name }} ({{ npc.kind }})
        </option>
      </select>
    </label>

    <label class="content-check">
      <input
        type="checkbox"
        :checked="hostile === true"
        @change="emit('update:hostile', ($event.target as HTMLInputElement).checked)"
      />
      Hostile
    </label>

    <div class="content-form-row">
      <span class="content-form-label">Action</span>
      <input
        class="content-input"
        type="text"
        maxlength="40"
        :value="action ?? ''"
        placeholder="parler, attaquer..."
        @change="onAction"
      />
    </div>

    <div class="content-form-row">
      <span class="content-form-label">Engage</span>
      <input
        class="content-input"
        type="number"
        min="0"
        max="20"
        step="1"
        :value="engage ?? ''"
        @change="onEngage"
      />
    </div>

    <div class="content-script-block">
      <strong>Interact</strong>
      <span>Code run when the player interacts with this character.</span>
      <ScriptContent
        :value="interact ?? ''"
        :assets="assets"
        :variables="variables"
        :functions="functions"
        @change="emit('update:interact', $event)"
        @asset-action="(action, ref, replace) => emit('assetAction', action, ref, replace)"
        @item-action="(ref, replace) => emit('itemAction', ref, replace)"
      />
    </div>

    <div class="content-script-block">
      <strong>Behavior</strong>
      <span>Code run when the character spawns; it can then move around.</span>
      <ScriptContent
        :value="movement ?? ''"
        :assets="assets"
        :variables="variables"
        :functions="functions"
        @change="emit('update:movement', $event)"
        @asset-action="(action, ref, replace) => emit('assetAction', action, ref, replace)"
        @item-action="(ref, replace) => emit('itemAction', ref, replace)"
      />
    </div>
  </div>
</template>
