<script setup lang="ts">
import CaseLayersPanel from '@/components/CaseLayersPanel.vue'

defineProps(['tileInfo', 'title', 'loadedTiles', 'walk', 'interact', 'tileNpcs', 'gameNpcs', 'scriptCompletionOptions', 'scriptVariables', 'scriptFunctions', 'customVars', 'tileInfoId', 'tile', 'paintFloor', 'addCaseLayer', 'emitLayerTint', 'emitLayerFlip', 'emitLayerOffset', 'emitLayerVariant', 'editImageAsset', 'openNpcSheet', 'onWalk', 'onInteract', 'removeNpcFromTile', 'assignNpcToTile', 'changeNpcScripts', 'onScriptAssetAction', 'onScriptItemAction'])
const emit = defineEmits<{
  paintTool: [tool: any]
  titleChange: [title: string]
  removeLayer: [layer: any]
  sides: [sides: any]
  indoor: [indoor: boolean]
  npcHostile: [hostile: boolean]
  npcEngagement: [engage: number, action: string]
  testScript: [request: any]
  tileStartVarChange: [key: string, value: unknown]
  tileStartVarRemove: [key: string]
  tileVarChange: [key: string, value: unknown]
  tileVarRemove: [key: string]
  tileCategoryChange: [category: string | undefined]
  tileTagsChange: [tags: string[]]
  tileCustomChange: [custom: Record<string, unknown> | undefined]
  removeRuntimeDecor: []
}>()
</script>

<template>
                            <section
                              class="script-map-tile-info-panel"
                              aria-label="Tile info"
                            >
                              <header class="script-map-tile-info-head">
                                <strong>Tile info</strong>
                                <button
                                  type="button"
                                  class="script-map-close"
                                  title="Close tile info"
                                  aria-label="Close tile info"
                                  @click="emit('paintTool', 'decor')"
                                >
                                  ×
                                </button>
                              </header>
                              <div class="script-map-tile-info-body">
                                <template v-if="tileInfo">
                                  <header class="tile-info-head">
                                    <div class="tile-info-title">
                                      <strong>{{ tileInfoId }}</strong>
                                      <input
                                        class="tile-info-alias"
                                        type="text"
                                        maxlength="80"
                                        placeholder="Alias"
                                        :value="title"
                                        aria-label="Tile alias"
                                        @input="emit('titleChange', ($event.target as HTMLInputElement).value)"
                                      />
                                    </div>
                                  </header>
                                  <div class="tile-info-body">
                                    <CaseLayersPanel
                                      :tile-info="tileInfo"
                                      :loaded-tiles="loadedTiles"
                                      :walk="walk"
                                      :interact="interact"
                                      :npcs="tileNpcs"
                                      :npc-choices="gameNpcs"
                                      :script-assets="scriptCompletionOptions"
                                      :script-variables="scriptVariables"
                                      :script-functions="scriptFunctions"
                                      :custom-vars="customVars"
                                      @add-layer="addCaseLayer"
                                      @change-asset="addCaseLayer"
                                      @remove-layer="emit('removeLayer', $event)"
                                      @tint="emitLayerTint"
                                      @flip="emitLayerFlip"
                                      @offset="emitLayerOffset"
                                      @variant="emitLayerVariant"
                                      @edit-asset="editImageAsset($event)"
                                      @sides="emit('sides', $event)"
                                      @indoor="emit('indoor', $event)"
                                      @walk-change="onWalk"
                                      @interact-change="onInteract"
                                      @open-npc="openNpcSheet"
                                      @remove-npc="removeNpcFromTile"
                                      @assign-npc="assignNpcToTile"
                                      @npc-scripts="changeNpcScripts"
                                      @npc-hostile="emit('npcHostile', $event)"
                                      @npc-engagement="(engage, action) => emit('npcEngagement', engage, action)"
                                      @script-asset-action="onScriptAssetAction"
                                      @script-item-action="onScriptItemAction"
                                      @test-script="emit('testScript', { kind: $event, x: tile.x, y: tile.y, floor: paintFloor })"
                                      @tile-start-var-change="(key, value) => emit('tileStartVarChange', key, value)"
                                      @tile-start-var-remove="(key) => emit('tileStartVarRemove', key)"
                                      @tile-var-change="(key, value) => emit('tileVarChange', key, value)"
                                      @tile-var-remove="(key) => emit('tileVarRemove', key)"
                                      @tile-category-change="(category) => emit('tileCategoryChange', category)"
                                      @tile-tags-change="(tags) => emit('tileTagsChange', tags)"
                                      @tile-custom-change="(custom) => emit('tileCustomChange', custom)"
                                      @remove-runtime-decor="emit('removeRuntimeDecor')"
                                    />
                                  </div>
                                </template>
                                <p v-else class="script-tile-info-empty">No tile selected.</p>
                              </div>
                            </section>
</template>

<style scoped src="./mapTileInfoPanel.css"></style>
