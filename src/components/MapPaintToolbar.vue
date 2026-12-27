<script setup lang="ts">
import { computed, ref } from 'vue'
import TileThumb from '@/components/TileThumb.vue'
import UsageThumb from '@/components/UsageThumb.vue'
import UiBarButton from '@/components/UiBarButton.vue'
import type { MapVisibleLayer } from '@/game/ideVisibility'
import type { FilterOp } from '@/game/imageFilters'
import { vPopupAnchor } from '@/composables/popupAnchor'

const props = defineProps([
  'activeFloorLabel',
  'activeMapToolId',
  'activatePaintTool',
  'autoVariant',
  'chooseMapFloor',
  'chooseNoToolTile',
  'chooseShape',
  'chooseToolMenuNpc',
  'chooseToolMenuPipette',
  'chooseToolMenuTile',
  'chooseToolMenuVariant',
  'chooseMultiTool',
  'clickMultiTool',
  'cloneLayers',
  'filteredNpcs',
  'filteredPaintGroups',
  'floors',
  'hasFilteredChoices',
  'infoTool',
  'eraserTool',
  'multiToolActive',
  'multiToolChoice',
  'multiToolChoices',
  'multiToolMenuOpen',
  'multiToolPortrait',
  'multiToolTile',
  'npcPortraits',
  'npcTool',
  'paintCanRedo',
  'paintCanUndo',
  'paintFloor',
  'paintShapes',
  'paintShape',
  'paintThumbVariant',
  'paintTileId',
  'paintTool',
  'paintVariant',
  'pipetteTool',
  'previewLayers',
  'previewLayersMenuOpen',
  'selectedMapLayer',
  'selectedPaintShape',
  'setTileSearchInput',
  'shapeApplicable',
  'shapeMenuOpen',
  'storeyMenuOpen',
  'tileSearch',
  'togglePreviewLayersMenu',
  'toggleShapeMenu',
  'toggleStoreyMenu',
  'variantIndexes',
])
const emit = defineEmits<{
  paintUndo: []
  paintRedo: []
  previewLayerToggle: [layer: MapVisibleLayer, visible: boolean]
  closeStoreyMenu: []
  closePreviewLayersMenu: []
  closeMultiToolMenu: []
  closeShapeMenu: []
  'update:tileSearch': [value: string]
}>()

const PREVIEW_LAYER_CHOICES: Array<{ key: MapVisibleLayer; label: string }> = [
  { key: 'roof', label: 'Roof' },
  { key: 'wallExt', label: 'Frontwall' },
  { key: 'wallInt', label: 'Backwall' },
  { key: 'decor', label: 'Decor' },
  { key: 'surface', label: 'Surface' },
  { key: 'ground', label: 'Floor' },
  { key: 'actors', label: 'Actors' },
]

function setAllPreviewLayers(visible: boolean): void {
  for (const layer of PREVIEW_LAYER_CHOICES) {
    emit('previewLayerToggle', layer.key, visible)
  }
}

interface UsageTile {
  id: string
  name: string
  imageId?: string
  imageName?: string
  url: string
  w: number
  h: number
  anim: number
  variants: number
  autoVariant?: boolean
  ops?: FilterOp[]
}

interface ImageGroup {
  key: string
  imageId: string
  imageName: string
  url: string
  w: number
  h: number
  anim: number
  variants: number
  usages: UsageTile[]
}

const openImageId = ref('')

const imageGroups = computed(() => {
  const groups = (props.filteredPaintGroups ?? []) as Array<{
    key: string
    label?: string
    tiles: UsageTile[]
  }>
  return groups.map((group) => {
    const images = new Map<string, ImageGroup>()
    for (const tile of group.tiles) {
      const imageId = tile.imageId ?? tile.id
      if (!images.has(imageId)) {
        images.set(imageId, {
          key: `${group.key}:${imageId}`,
          imageId,
          imageName: tile.imageName ?? tile.name,
          url: tile.url,
          w: tile.w,
          h: tile.h,
          anim: tile.anim,
          variants: tile.variants,
          usages: [],
        })
      }
      images.get(imageId)!.usages.push(tile)
    }
    return { ...group, images: [...images.values()] }
  }).filter((group) => group.images.length)
})

function isImageActive(image: ImageGroup): boolean {
  return image.usages.some((usage) => usage.id === props.paintTileId)
}

function isImageOpen(image: ImageGroup): boolean {
  return openImageId.value === image.imageId || isImageActive(image)
}

function toggleImage(image: ImageGroup): void {
  openImageId.value = image.imageId
  const first = image.usages[0]
  if (!first) return
  const auto = Boolean((props as { autoVariant?: (tile: UsageTile) => boolean }).autoVariant?.(first))
  if (image.usages.length === 1 && (auto || first.variants <= 1)) {
    props.chooseToolMenuTile?.(first)
  }
}

function usageVariants(usage: UsageTile): number[] {
  const auto = Boolean((props as { autoVariant?: (tile: UsageTile) => boolean }).autoVariant?.(usage))
  if (auto || usage.variants <= 1) return [0]
  return (props.variantIndexes?.(usage.variants) ?? [0]) as number[]
}

function selectUsageVariant(usage: UsageTile, variant: number): void {
  props.chooseToolMenuTile?.(usage)
  const auto = Boolean((props as { autoVariant?: (tile: UsageTile) => boolean }).autoVariant?.(usage))
  if (!auto && usage.variants > 1) props.chooseToolMenuVariant?.(variant)
  openImageId.value = ''
}

</script>

<template>
              <div
                class="paint-toolbar"
                :class="{ 'paint-toolbar--eraser': paintTool === 'erase' }"
              >
                <div class="paint-toolbar-tool map-multi-tool-picker">
                  <UiBarButton
                    class="map-multi-tool-button"
                    :label="paintTool === 'pipette' ? 'Pipette' : multiToolChoice.label"
                    :active="multiToolActive"
                    :title="paintTool === 'pipette' ? pipetteTool?.title : multiToolChoice.title"
                    :aria-expanded="multiToolMenuOpen"
                    aria-haspopup="menu"
                    @click="clickMultiTool()"
                  >
                    <span class="paint-toolbar-icon-group">
                      <svg
                        v-if="paintTool === 'pipette'"
                        class="paint-tool-icon"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          v-for="(path, index) in pipetteTool?.paths ?? []"
                          :key="index"
                          :d="path"
                        />
                      </svg>
                      <TileThumb
                        v-else-if="multiToolTile"
                        :url="multiToolTile.url"
                        :w="multiToolTile.w"
                        :h="multiToolTile.h"
                        :anim="Math.max(1, multiToolTile.anim)"
                        :variants="Math.max(1, multiToolTile.variants)"
                        :variant="paintThumbVariant(multiToolTile)"
                        :size="24"
                      />
                      <img
                        v-else-if="selectedMapLayer === 'npc' && multiToolPortrait"
                        :src="multiToolPortrait"
                        class="map-tile-npc-avatar"
                        alt=""
                      />
                      <svg v-else class="paint-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          v-for="(path, index) in multiToolChoice.paths"
                          :key="index"
                          :d="path"
                        />
                      </svg>
                      <span class="paint-toolbar-tool-caret" aria-hidden="true">▾</span>
                    </span>
                  </UiBarButton>
                  <template v-if="multiToolMenuOpen">
                    <div class="paint-tool-backdrop" @click="emit('closeMultiToolMenu')" />
                    <div
                      class="paint-tool-menu map-multi-tool-menu"
                      v-popup-anchor
                      role="dialog"
                      aria-label="Paint tools"
                    >
                      <div class="map-multi-tool-rail" role="group" aria-label="Paint tool">
                        <UiBarButton
                          v-for="tool in multiToolChoices"
                          :key="tool.id"
                          class="map-multi-tool-rail-button"
                          :label="tool.label"
                          :active="activeMapToolId === tool.id"
                          :pressed="activeMapToolId === tool.id"
                          :title="tool.title"
                          @click="chooseMultiTool(tool)"
                        >
                          <svg class="paint-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
                            <path
                              v-for="(path, index) in tool.paths"
                              :key="index"
                              :d="path"
                            />
                          </svg>
                        </UiBarButton>
                      </div>
                      <div class="map-multi-tool-panel">
                        <div class="map-tile-search-row">
                          <input
                            :ref="setTileSearchInput"
                            :value="tileSearch" @input="emit('update:tileSearch', ($event.target as HTMLInputElement).value)"
                            class="map-tile-search"
                            type="search"
                            :placeholder="selectedMapLayer === 'npc' ? 'Search actors' : 'Search tiles'"
                            aria-label="Search tiles"
                            @click.stop
                          />
                          <button
                            type="button"
                            class="map-tile-pipette"
                            :title="pipetteTool?.title"
                            aria-label="Pipette"
                            @click.stop="chooseToolMenuPipette(); emit('closeMultiToolMenu')"
                          >
                            <svg class="paint-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
                              <path
                                v-for="(d, index) in pipetteTool?.paths ?? []"
                                :key="index"
                                :d="d"
                              />
                            </svg>
                          </button>
                        </div>
                        <div class="map-tile-list">
                        <button
                          type="button"
                          role="menuitemradio"
                          :aria-checked="!paintTileId"
                          class="paint-tool-option map-tile-option"
                          :class="{ 'paint-tool-option--active': !paintTileId }"
                          @click="chooseNoToolTile(); emit('closeMultiToolMenu')"
                        >
                          <span class="map-tile-none" aria-hidden="true" />
                          <span class="map-tile-option-name">None</span>
                          <span v-if="!paintTileId" class="map-layer-check" aria-hidden="true">
                            ✓
                          </span>
                        </button>
                        <template v-for="group in imageGroups" :key="group.key">
                          <div v-if="group.label" class="map-layer-group-title">
                            {{ group.label }}
                          </div>
                          <div
                            v-for="image in group.images"
                            :key="image.imageId"
                            class="map-tile-entry"
                          >
                            <button
                              type="button"
                              role="menuitemradio"
                              :aria-checked="isImageActive(image)"
                              class="paint-tool-option map-tile-option"
                              :class="{ 'paint-tool-option--active': isImageActive(image) }"
                              @click="toggleImage(image)"
                            >
                              <span class="map-tile-thumb">
                                <TileThumb
                                  :url="image.url"
                                  :w="image.w"
                                  :h="image.h"
                                  :anim="Math.max(1, image.anim)"
                                  :variants="Math.max(1, image.variants)"
                                  :variant="0"
                                  :size="28"
                                />
                                <span
                                  v-if="image.variants > 1"
                                  class="map-tile-variant-badge"
                                >
                                  ({{ image.variants }})
                                </span>
                              </span>
                              <span class="map-tile-option-name">{{ image.imageName }}</span>
                              <span
                                v-if="isImageActive(image)"
                                class="map-layer-check"
                                aria-hidden="true"
                              >
                                ✓
                              </span>
                            </button>
                            <div
                              v-if="isImageOpen(image)"
                              class="map-tile-usage-grid"
                            >
                              <div
                                v-for="usage in image.usages"
                                :key="usage.id"
                                class="map-tile-usage-row"
                              >
                                <span class="map-tile-usage-name">{{ usage.name }}</span>
                                <div class="map-tile-variants">
                                  <button
                                    v-for="variant in usageVariants(usage)"
                                    :key="variant"
                                    type="button"
                                    class="map-tile-variant"
                                    :class="{
                                      'map-tile-variant--active':
                                        paintTileId === usage.id && paintVariant === variant,
                                    }"
                                    :title="`${usage.name} variant ${variant + 1}`"
                                    @click="selectUsageVariant(usage, variant)"
                                  >
                                    <UsageThumb
                                      :url="usage.url"
                                      :w="usage.w"
                                      :h="usage.h"
                                      :anim="Math.max(1, usage.anim)"
                                      :variants="Math.max(1, usage.variants)"
                                      :variant="variant"
                                      :size="24"
                                      :ops="usage.ops ?? []"
                                    />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        </template>
                        <template v-if="selectedMapLayer === 'npc' && filteredNpcs.length">
                          <div class="map-layer-group-title">Actors</div>
                          <button
                            type="button"
                            role="menuitemradio"
                            :aria-checked="paintTool === 'npc' && !cloneLayers.npc.npcId"
                            class="paint-tool-option map-tile-option"
                            :class="{
                              'paint-tool-option--active':
                                paintTool === 'npc' && !cloneLayers.npc.npcId,
                            }"
                            @click="chooseToolMenuNpc({ id: '' }); emit('closeMultiToolMenu')"
                          >
                            <span class="map-tile-none" aria-hidden="true" />
                            <span class="map-tile-option-name">None</span>
                            <span
                              v-if="paintTool === 'npc' && !cloneLayers.npc.npcId"
                              class="map-layer-check"
                              aria-hidden="true"
                            >
                              ✓
                            </span>
                          </button>
                          <button
                            v-for="npc in filteredNpcs"
                            :key="npc.id"
                            type="button"
                            role="menuitemradio"
                            :aria-checked="paintTool === 'npc' && cloneLayers.npc.npcId === npc.id"
                            class="paint-tool-option map-tile-option"
                            :class="{
                              'paint-tool-option--active':
                                paintTool === 'npc' && cloneLayers.npc.npcId === npc.id,
                            }"
                            @click="chooseToolMenuNpc(npc); emit('closeMultiToolMenu')"
                          >
                            <img
                              v-if="npcPortraits[npc.id]"
                              :src="npcPortraits[npc.id]"
                              class="map-tile-npc-avatar"
                              alt=""
                            />
                            <span v-else class="map-tile-npc-icon" aria-hidden="true">
                              <svg class="paint-tool-icon" viewBox="0 0 24 24">
                                <path
                                  v-for="(d, index) in npcTool?.paths ?? []"
                                  :key="index"
                                  :d="d"
                                />
                              </svg>
                            </span>
                            <span class="map-tile-option-name">{{ npc.name }}</span>
                            <span
                              v-if="paintTool === 'npc' && cloneLayers.npc.npcId === npc.id"
                              class="map-layer-check"
                              aria-hidden="true"
                            >
                              ✓
                            </span>
                          </button>
                        </template>
                        <p v-if="!hasFilteredChoices" class="map-tile-empty">
                          No tiles
                        </p>
                        </div>
                      </div>
                    </div>
                  </template>
                </div>
                <UiBarButton
                  class="map-eraser-button"
                  label="Eraser"
                  :active="paintTool === 'erase'"
                  :title="eraserTool?.title"
                  @click="activatePaintTool('erase')"
                >
                  <svg class="paint-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      v-for="(path, index) in eraserTool?.paths ?? []"
                      :key="index"
                      :d="path"
                    />
                  </svg>
                </UiBarButton>
                <div v-if="shapeApplicable" class="paint-toolbar-tool map-shape-picker">
                  <UiBarButton
                    class="map-shape-button"
                    :label="selectedPaintShape.label"
                    :aria-expanded="shapeMenuOpen"
                    aria-haspopup="menu"
                    :title="selectedPaintShape.title"
                    @click="toggleShapeMenu"
                  >
                    <span class="paint-toolbar-icon-group">
                      <svg class="paint-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          v-for="(d, index) in selectedPaintShape.paths"
                          :key="index"
                          :d="d"
                        />
                      </svg>
                      <span class="paint-toolbar-tool-caret" aria-hidden="true">▾</span>
                    </span>
                  </UiBarButton>
                  <template v-if="shapeMenuOpen">
                    <div class="paint-tool-backdrop" @click="emit('closeShapeMenu')" />
                    <div
                      class="paint-tool-menu map-shape-menu"
                      v-popup-anchor
                      role="menu"
                      aria-label="Choose brush shape"
                    >
                      <button
                        v-for="shape in paintShapes"
                        :key="shape.id"
                        type="button"
                        role="menuitemradio"
                        :aria-checked="shape.id === paintShape"
                        class="paint-tool-option"
                        :class="{ 'paint-tool-option--active': shape.id === paintShape }"
                        @click="chooseShape(shape)"
                      >
                        <svg class="paint-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
                          <path v-for="(d, index) in shape.paths" :key="index" :d="d" />
                        </svg>
                        <span class="map-tile-option-name">{{ shape.label }}</span>
                        <span
                          v-if="shape.id === paintShape"
                          class="map-layer-check"
                          aria-hidden="true"
                        >
                          ✓
                        </span>
                      </button>
                    </div>
                  </template>
                </div>
                <UiBarButton
                  class="map-info-tool"
                  label="Info"
                  :active="paintTool === 'info'"
                  :title="infoTool?.title"
                  @click="activatePaintTool('info')"
                >
                  <svg class="paint-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      v-for="(path, index) in infoTool?.paths ?? []"
                      :key="index"
                      :d="path"
                    />
                  </svg>
                </UiBarButton>
                <UiBarButton
                  class="map-undo-tool"
                  label="Undo"
                  :disabled="!paintCanUndo"
                  title="Undo the last stroke (Ctrl+Z)"
                  @click="emit('paintUndo')"
                >
                  <svg class="paint-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9 14L4 9l5-5" />
                    <path d="M4 9h10a6 6 0 0 1 6 6v1" />
                  </svg>
                </UiBarButton>
                <UiBarButton
                  class="map-redo-tool"
                  label="Redo"
                  :disabled="!paintCanRedo"
                  title="Redo the last undone stroke (Ctrl+Shift+Z)"
                  @click="emit('paintRedo')"
                >
                  <svg class="paint-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M15 14l5-5-5-5" />
                    <path d="M20 9H10a6 6 0 0 0-6 6v1" />
                  </svg>
                </UiBarButton>
                <div class="paint-toolbar-tool map-storey-picker">
                  <UiBarButton
                    class="map-storey-button"
                    :label="activeFloorLabel"
                    :aria-expanded="storeyMenuOpen"
                    aria-haspopup="menu"
                    title="Choose storey"
                    @click="toggleStoreyMenu()"
                  >
                    <svg class="paint-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 3l9 5-9 5-9-5 9-5z" />
                      <path d="M3 13l9 5 9-5" />
                      <path d="M3 18l9 5 9-5" />
                    </svg>
                  </UiBarButton>
                  <template v-if="storeyMenuOpen">
                    <div class="paint-tool-backdrop" @click="emit('closeStoreyMenu')" />
                    <div
                      class="paint-tool-menu map-storey-menu"
                      v-popup-anchor
                      role="menu"
                      aria-label="Choose storey"
                    >
                      <div class="map-layer-group-title">Storey</div>
                      <button
                        v-for="floor in floors"
                        :key="floor.value"
                        type="button"
                        role="menuitemradio"
                        :aria-checked="floor.value === paintFloor"
                        class="paint-tool-option"
                        :class="{ 'paint-tool-option--active': floor.value === paintFloor }"
                        @click="chooseMapFloor(floor.value)"
                      >
                        <span class="map-layer-check" aria-hidden="true">
                          {{ floor.value === paintFloor ? '✓' : '' }}
                        </span>
                        <span>{{ floor.label }}</span>
                      </button>
                    </div>
                  </template>
                </div>
                <div class="paint-toolbar-tool map-visible-layers-picker">
                  <UiBarButton
                    class="map-visible-layers-button"
                    label="Layers"
                    :aria-expanded="previewLayersMenuOpen"
                    aria-haspopup="menu"
                    title="Choose visible layers"
                    @click="togglePreviewLayersMenu()"
                  >
                    <svg class="paint-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  </UiBarButton>
                  <template v-if="previewLayersMenuOpen">
                    <div class="paint-tool-backdrop" @click="emit('closePreviewLayersMenu')" />
                    <div
                      class="paint-tool-menu map-visible-layers-menu"
                      v-popup-anchor
                      role="menu"
                      aria-label="Choose visible layers"
                    >
                      <div class="map-visible-layers-column">
                        <label
                          v-for="layer in PREVIEW_LAYER_CHOICES"
                          :key="layer.key"
                          class="paint-tool-option map-visible-layer-option"
                        >
                          <input
                            type="checkbox"
                            :checked="previewLayers[layer.key]"
                            @change="
                              emit(
                                'previewLayerToggle',
                                layer.key,
                                ($event.target as HTMLInputElement).checked,
                              )
                            "
                          />
                          <span class="map-tile-option-name">{{ layer.label }}</span>
                        </label>
                      </div>
                      <div class="map-visible-layers-actions">
                        <button
                          type="button"
                          class="paint-tool-option"
                          @click="setAllPreviewLayers(true)"
                        >
                          All
                        </button>
                        <button
                          type="button"
                          class="paint-tool-option"
                          @click="setAllPreviewLayers(false)"
                        >
                          None
                        </button>
                      </div>
                    </div>
                  </template>
                </div>
              </div>
</template>

<style scoped src="./paintToolbar.css"></style>
