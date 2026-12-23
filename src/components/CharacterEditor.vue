<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import LayerPicker, { type LayerOption } from '@/components/LayerPicker.vue'
import LayerThumb from '@/components/LayerThumb.vue'
import {
  displayName,
  layerLabel,
  layerOrder,
  SET_LABELS,
  type CharEditRequest,
} from '@/components/characterEditor'
import { useGameData } from '@/game/gameDataContext'
import {
  canonicalAppearanceLayers,
  effectiveAppearanceLayers,
  findEquivalentLayerFile,
  randomLayersForSet,
  type CharLayer,
  type CharSet,
} from '@/game/chars'
import {
  clearCharacterAssetCache,
  renderLayerFrame,
  resolveLayer,
  type ResolvedLayer,
} from '@/game/render/three/characterFrames'
import { DEFAULT_APPEARANCE, type NpcAppearance } from '@/game/npcs'

const props = defineProps<{
  revision?: number
  /** Jeu dont on édite les surcharges de personnages. */
  gameId?: string
  /** Apparence contrôlée (fiche PNJ) ; absente = éditeur autonome. */
  appearance?: NpcAppearance | null
  /** Affiche seulement la vue 4 directions, sans contrôles d'édition. */
  previewOnly?: boolean
  /** Dialogue de composition : vue room uniquement. */
  roomOnly?: boolean
}>()
const gameData = useGameData()

const emit = defineEmits<{
  edit: [request: CharEditRequest]
  'update:appearance': [value: NpcAppearance]
}>()

const CELL_WIDTH = 32
const DEFAULT_CELL_HEIGHT = 32
const FPS = 6
const DIRECTIONS = ['Down', 'Left', 'Right', 'Up']
/** Ordre de marche : contact, neutre, contact opposé, neutre (ping-pong). */
const FRAME_PATTERN = [0, 1, 2, 1]
/** La rangée « gauche » de Pipoya est dans l'ordre inverse de la rangée droite. */
const LEFT_DIRECTION = 1

const ROOM_WIDTH = 96
const ROOM_HEIGHT = 128
const ROOM_TILE = 32
/** Boucle rectangulaire : bas → droite → haut → gauche → bas. */
const ROOM_PATH = [
  { x: 20, y: 116 },
  { x: 76, y: 116 },
  { x: 76, y: 72 },
  { x: 20, y: 72 },
]
const ROOM_DIRECTIONS = [2, 3, 1, 0]
const ROOM_SEGMENTS = ROOM_PATH.map((start, index) => {
  const end = ROOM_PATH[(index + 1) % ROOM_PATH.length]!
  return {
    start,
    end,
    direction: ROOM_DIRECTIONS[index]!,
    length: Math.abs(end.x - start.x) + Math.abs(end.y - start.y),
  }
})
const ROOM_PERIMETER = ROOM_SEGMENTS.reduce((total, segment) => total + segment.length, 0)
const ROOM_SPEED = 32
const ROOM_CLONES = 3
const WALK_STEP_MS = 1000 / FPS

type PreviewMode = 'room' | 'grid'
const previewMode = ref<PreviewMode>(props.previewOnly ? 'grid' : 'room')

watch(
  () => props.roomOnly,
  (only) => {
    if (only) previewMode.value = 'room'
  },
)

const sets = ref<CharSet[]>([])
const setId = ref('')
const loading = ref(true)
const error = ref('')
/** Fichier choisi par catégorie ; absent = couche vide. */
const selection = ref<Record<string, string>>({})
const pickerFolder = ref<string | null>(null)
const pickerPreviews = ref<Record<string, string>>({})
const frame = ref(0)
const canvasEl = ref<HTMLCanvasElement | null>(null)
interface LayerFrames {
  front?: HTMLCanvasElement[]
  back?: HTMLCanvasElement[]
}
const images = shallowRef<Map<string, LayerFrames>>(new Map())
let distance = 0
let lastTick = 0
let lastStep = 0

const revision = computed(() => props.revision ?? 0)
const activeSet = computed(() => sets.value.find((entry) => entry.id === setId.value) ?? null)
const cellHeight = computed(() => activeSet.value?.geometry?.to[1] ?? DEFAULT_CELL_HEIGHT)
const SHADOW_LAYERS = new Set(['13Shadow', '18Shadow'])
function isShadowLayer(folder: string): boolean {
  return SHADOW_LAYERS.has(folder)
}

const layers = computed(() => {
  const entries = activeSet.value?.layers ?? []
  return [...entries].sort((left, right) => layerOrder(left.folder) - layerOrder(right.folder))
})

/** Couches dérivées automatiquement : pas de choix manuel dans la liste. */
const AUTO_LAYERS = new Set(['03HairHat', '07HairHat'])
const visibleLayers = computed(() =>
  layers.value.filter((layer) => !AUTO_LAYERS.has(layer.folder)),
)

const pickerLayer = computed(
  () => layers.value.find((layer) => layer.folder === pickerFolder.value) ?? null,
)

/** Les couches réellement rendues : cheveux normaux ou variante sous chapeau. */
const effectiveSelection = computed(() => {
  const set = activeSet.value
  return set ? effectiveAppearanceLayers(set, selection.value) : selection.value
})
const pickerOptions = computed<LayerOption[]>(() => {
  const layer = pickerLayer.value
  if (!layer) return []
  return layer.files
    .filter((file) => file !== 'none.png')
    .map((file) => {
      const preview = pickerPreviews.value[`${layer.folder}:${file}`]
      return {
        value: file,
        label: displayName(file),
        url: preview ?? fileUrl(layer.folder, file),
        // Les aperçus sont déjà rendus en une frame 32×64.
        backed: preview ? false : layer.backed,
      }
    })
})

function fileUrl(folder: string, file: string): string {
  const set = encodeURIComponent(setId.value)
  const category = encodeURIComponent(folder)
  const game = encodeURIComponent(props.gameId ?? 'demo')
  return `/api/chars/${set}/${category}/${encodeURIComponent(file)}?game=${game}&v=${revision.value}`
}

function selectedFile(layer: CharLayer): string {
  // Le choix de cheveux reste visible même quand la variante sous chapeau le
  // remplace dans le rendu.
  return selection.value[layer.folder] ?? effectiveSelection.value[layer.folder] ?? ''
}

/** Fichier de la couche à charger pour le rendu. */
function effectiveFile(layer: CharLayer): string {
  return effectiveSelection.value[layer.folder] ?? ''
}

function selectedUrl(layer: CharLayer): string {
  const file = selectedFile(layer)
  return file ? fileUrl(layer.folder, file) : ''
}

function defaultSelection(id: string): Record<string, string> {
  if (id === DEFAULT_APPEARANCE.set) return { ...DEFAULT_APPEARANCE.layers }
  const next: Record<string, string> = {}
  const set = sets.value.find((entry) => entry.id === id)
  const skin = set?.layers.find((layer) => layer.folder === '00Skin')
  const file = skin?.files.find((name) => name !== 'none.png')
  if (skin && file) next[skin.folder] = file
  return next
}

function selectSet(id: string): void {
  setId.value = id
  selection.value = defaultSelection(id)
  frame.value = 0
}

/** L'apparence contrôlée suit la sélection dès que l'utilisateur la change. */
function commitAppearance(): void {
  const set = activeSet.value
  const layers = set ? effectiveAppearanceLayers(set, selection.value) : { ...selection.value }
  emit('update:appearance', { set: setId.value, layers })
}

function onSetChange(event: Event): void {
  selectSet((event.target as HTMLSelectElement).value)
  commitAppearance()
}

/** Tire toutes les couches au hasard dans le set courant, sans changer le set. */
function randomizeLayers(): void {
  const set = activeSet.value
  if (!set) return
  const layers = randomLayersForSet(set)
  if (!layers) return
  selection.value = layers
  commitAppearance()
}

function sameLayers(left: Record<string, string>, right: Record<string, string>): boolean {
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length) return false
  return leftKeys.every((key) => left[key] === right[key])
}

/** Applique l'apparence d'un PNJ, ou le premier set si elle est vide. */
function applyAppearance(appearance: NpcAppearance | null | undefined): void {
  if (!appearance) return
  const target = sets.value.find((entry) => entry.id === appearance.set)
  if (target) {
    const canonicalLayers = canonicalAppearanceLayers(target, appearance.layers)
    if (target.id === setId.value && sameLayers(selection.value, canonicalLayers)) return
    setId.value = target.id
    selection.value = canonicalLayers
    frame.value = 0
    return
  }
  // Set inconnu (ou vide) : premier set et peau par défaut, puis on remonte
  // l'apparence normalisée pour qu'elle soit enregistrée dans la fiche.
  const first = sets.value.find((entry) => entry.layers.length > 0)
  if (!first) return
  setId.value = first.id
  selection.value = defaultSelection(first.id)
  frame.value = 0
  commitAppearance()
}

function openPicker(folder: string): void {
  pickerFolder.value = folder
  void loadPickerPreviews(folder)
}

async function loadPickerPreviews(folder: string): Promise<void> {
  const set = activeSet.value
  const layer = layers.value.find((entry) => entry.folder === folder)
  if (!set?.geometry || !layer) return
  const geometry = set.geometry

  const next: Record<string, string> = {}
  await Promise.all(
    layer.files
      .filter((file) => file !== 'none.png')
      .map(async (file) => {
        try {
          const asset = await resolveLayer(
            props.gameId ?? 'demo',
            set.id,
            folder,
            file,
            layer.backed,
          )
          const image = asset.front ?? asset.back
          if (!image) return
          const side = asset.front ? 'front' : 'back'
          const rendered = renderLayerFrame(
            image,
            0,
            0,
            geometry,
            asset.colormaps[side],
          )
          const canvas = document.createElement('canvas')
          canvas.width = rendered.width
          canvas.height = rendered.height
          const context = canvas.getContext('2d')
          if (!context) return
          context.imageSmoothingEnabled = false
          context.drawImage(rendered, 0, 0)
          next[`${folder}:${file}`] = canvas.toDataURL('image/png')
        } catch {
          // Une option invalide reste sans aperçu.
        }
      }),
  )
  pickerPreviews.value = next
}

function choose(file: string): void {
  const folder = pickerFolder.value
  if (!folder) return
  const next = { ...selection.value }
  const hairFolder =
    folder === '03HairHat' ? '03Hair' : folder === '07HairHat' ? '06Hair' : null
  if (file && hairFolder) {
    // Choisir une variante sous chapeau revient à choisir les cheveux
    // correspondants ; la couche sous chapeau est dérivée automatiquement.
    const hair = activeSet.value
      ? findEquivalentLayerFile(activeSet.value, hairFolder, file)
      : undefined
    if (hair) {
      next[hairFolder] = hair
      delete next[folder]
    } else {
      next[folder] = file
    }
  } else if (file) {
    next[folder] = file
    if (folder === '03Hair') delete next['03HairHat']
    if (folder === '06Hair') delete next['07HairHat']
  } else {
    delete next[folder]
  }
  selection.value = next
  pickerFolder.value = null
  commitAppearance()
}

function editLayer(layer: CharLayer): void {
  const file = selectedFile(layer)
  if (!file) return
  const clips = activeSet.value?.clips?.variants ?? {}
  const geometry = activeSet.value?.geometry
  const variantNames = Object.entries(clips)
    .sort((left, right) => left[1].row - right[1].row)
    .map(([name]) => name)
    .slice(0, layer.variants)
  emit('edit', {
    setId: setId.value,
    folder: layer.folder,
    file,
    label: layerLabel(layer.folder),
    backed: layer.backed,
    variants: layer.variants,
    cellWidth: geometry?.from[0] ?? 32,
    cellHeight: geometry?.from[1] ?? 32,
    variantNames,
    availableVariantNames: Object.entries(clips)
      .sort((left, right) => left[1].row - right[1].row)
      .map(([name]) => name),
    appearance: { set: setId.value, layers: { ...selection.value } },
  })
}

let loadToken = 0

async function loadImages(): Promise<void> {
  const token = ++loadToken
  clearCharacterAssetCache()
  const set = activeSet.value
  if (!set?.geometry) {
    images.value = new Map()
    render()
    return
  }
  const geometry = set.geometry
  const next = new Map<string, LayerFrames>()
  await Promise.all(
    layers.value.map(async (layer) => {
      const file = effectiveFile(layer)
      if (!file) return
      let asset: ResolvedLayer
      try {
        asset = await resolveLayer(props.gameId ?? 'demo', set.id, layer.folder, file, layer.backed)
      } catch {
        return
      }
      const frames: LayerFrames = {}
      for (const side of ['front', 'back'] as const) {
        const image = asset[side]
        if (!image) continue
        const rendered: HTMLCanvasElement[] = []
        for (let direction = 0; direction < 4; direction++) {
          for (let frameIndex = 0; frameIndex < 3; frameIndex++) {
            rendered[direction * 3 + frameIndex] = renderLayerFrame(
              image,
              direction,
              frameIndex,
              geometry,
              asset.colormaps[side],
            )
          }
        }
        frames[side] = rendered
      }
      next.set(layer.folder, frames)
    }),
  )
  if (token !== loadToken) return
  images.value = next
  render()
}

function frameIndexFor(direction: number, phase = 0): number {
  const base = FRAME_PATTERN[(frame.value + phase) % FRAME_PATTERN.length] ?? 0
  return direction === LEFT_DIRECTION ? 2 - base : base
}

function drawCell(
  context: CanvasRenderingContext2D,
  image: HTMLCanvasElement,
  destX: number,
  destY: number,
): void {
  context.drawImage(image, destX, destY)
}

function layerFrame(
  frames: LayerFrames | undefined,
  side: 'front' | 'back',
  direction: number,
  frameIndex: number,
): HTMLCanvasElement | undefined {
  return frames?.[side]?.[direction * 3 + frameIndex]
}

function renderGrid(context: CanvasRenderingContext2D): void {
  const shadow = layers.value.find((layer) => isShadowLayer(layer.folder))
  for (let direction = 0; direction < 4; direction++) {
    const frameIndex = frameIndexFor(direction)
    const shadowImage = shadow
      ? layerFrame(images.value.get(shadow.folder), 'front', direction, frameIndex)
      : undefined
    if (shadowImage) drawCell(context, shadowImage, direction * CELL_WIDTH, 0)
  }

  for (const layer of layers.value) {
    if (!layer.backed) continue
    for (let direction = 0; direction < 4; direction++) {
      const image = layerFrame(
        images.value.get(layer.folder),
        'back',
        direction,
        frameIndexFor(direction),
      )
      if (image) drawCell(context, image, direction * CELL_WIDTH, 0)
    }
  }

  for (const layer of layers.value) {
    if (isShadowLayer(layer.folder)) continue
    for (let direction = 0; direction < 4; direction++) {
      const image = layerFrame(
        images.value.get(layer.folder),
        'front',
        direction,
        frameIndexFor(direction),
      )
      if (image) drawCell(context, image, direction * CELL_WIDTH, 0)
    }
  }
}

function roomPosition(at: number): { x: number; y: number; direction: number } {
  let remaining = ((at % ROOM_PERIMETER) + ROOM_PERIMETER) % ROOM_PERIMETER
  for (const segment of ROOM_SEGMENTS) {
    if (remaining <= segment.length) {
      const ratio = segment.length === 0 ? 0 : remaining / segment.length
      return {
        x: segment.start.x + (segment.end.x - segment.start.x) * ratio,
        y: segment.start.y + (segment.end.y - segment.start.y) * ratio,
        direction: segment.direction,
      }
    }
    remaining -= segment.length
  }
  return { ...ROOM_PATH[0]!, direction: ROOM_DIRECTIONS[0]! }
}

function drawRoom(context: CanvasRenderingContext2D): void {
  for (let row = 0; row < 4; row++) {
    for (let column = 0; column < 3; column++) {
      context.fillStyle = (row + column) % 2 === 0 ? '#2a3d33' : '#30463a'
      context.fillRect(column * ROOM_TILE, row * ROOM_TILE, ROOM_TILE, ROOM_TILE)
    }
  }
  // Murs de 4 px sur tout le tour.
  context.fillStyle = '#121a36'
  context.fillRect(0, 0, ROOM_WIDTH, 4)
  context.fillRect(0, ROOM_HEIGHT - 4, ROOM_WIDTH, 4)
  context.fillRect(0, 0, 4, ROOM_HEIGHT)
  context.fillRect(ROOM_WIDTH - 4, 0, 4, ROOM_HEIGHT)
  // Bande de mur en haut, avec un filet clair.
  context.fillStyle = '#1c2850'
  context.fillRect(4, 4, ROOM_WIDTH - 8, 4)
  context.fillStyle = '#3a5ac0'
  context.fillRect(4, 6, ROOM_WIDTH - 8, 2)
}

function renderRoom(context: CanvasRenderingContext2D): void {
  drawRoom(context)

  const clones = Array.from({ length: ROOM_CLONES }, (_, phase) => {
    const position = roomPosition(distance + (phase * ROOM_PERIMETER) / ROOM_CLONES)
    return { ...position, phase }
  }).sort((left, right) => left.y - right.y)

  for (const clone of clones) {
    const destX = Math.round(clone.x - CELL_WIDTH / 2)
    const destY = Math.round(clone.y - cellHeight.value)
    const frameIndex = frameIndexFor(clone.direction, clone.phase)

    const shadow = layers.value.find((layer) => isShadowLayer(layer.folder))
    const shadowImage = shadow
      ? layerFrame(images.value.get(shadow.folder), 'front', clone.direction, frameIndex)
      : undefined
    if (shadowImage) drawCell(context, shadowImage, destX, destY)

    for (const layer of layers.value) {
      if (!layer.backed) continue
      const image = layerFrame(images.value.get(layer.folder), 'back', clone.direction, frameIndex)
      if (image) drawCell(context, image, destX, destY)
    }
    for (const layer of layers.value) {
      if (isShadowLayer(layer.folder)) continue
      const image = layerFrame(images.value.get(layer.folder), 'front', clone.direction, frameIndex)
      if (image) drawCell(context, image, destX, destY)
    }
  }
}

function render(): void {
  const canvas = canvasEl.value
  if (!canvas) return
  const context = canvas.getContext('2d')
  if (!context) return
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingEnabled = false
  if (previewMode.value === 'room') renderRoom(context)
  else renderGrid(context)
}

async function setPreviewMode(mode: PreviewMode): Promise<void> {
  if (previewMode.value === mode) return
  previewMode.value = mode
  await nextTick()
  render()
}

let raf = 0

function tick(time: number): void {
  raf = requestAnimationFrame(tick)
  const delta = lastTick === 0 ? 0 : Math.min(0.05, (time - lastTick) / 1000)
  lastTick = time
  if (previewMode.value === 'room' && delta > 0) {
    distance = (distance + ROOM_SPEED * delta) % ROOM_PERIMETER
  }
  if (time - lastStep >= WALK_STEP_MS) {
    lastStep = time
    frame.value = (frame.value + 1) % FRAME_PATTERN.length
  }
  render()
}

watch([setId, selection, revision], () => void loadImages(), { deep: true })

watch(
  () => props.appearance,
  (value) => applyAppearance(value),
  { deep: true },
)

// Les sets arrivent après le montage : applique l'apparence une fois connus.
watch(sets, () => {
  if (props.appearance) applyAppearance(props.appearance)
})

onMounted(async () => {
  try {
    sets.value = await gameData.value?.loadCharSetsData() ?? []
    const first = sets.value.find((entry) => entry.layers.length > 0)
    if (props.appearance) applyAppearance(props.appearance)
    else if (first) selectSet(first.id)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Impossible de charger la bibliothèque de personnages.'
  } finally {
    loading.value = false
  }
  await nextTick()
  await loadImages()
  raf = requestAnimationFrame(tick)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  loadToken++
})
</script>

<template>
  <section
    class="character-editor"
    :class="{ 'character-editor--dialog': roomOnly, 'character-editor--preview': previewOnly }"
  >

    <p v-if="loading" class="character-editor-state">Loading…</p>
    <p v-else-if="error" class="character-editor-state character-editor-state--error">
      {{ error }}
    </p>
    <div v-else class="character-editor-body">
      <div
        class="character-preview"
        :class="{
          'character-preview--room': previewMode === 'room',
          'character-preview--grid': previewMode === 'grid',
        }"
      >
        <div v-if="!previewOnly && !roomOnly" class="character-preview-modes" role="group" aria-label="Preview type">
          <button
            type="button"
            class="character-preview-mode"
            :class="{ 'character-preview-mode--active': previewMode === 'room' }"
            @click="setPreviewMode('room')"
          >
            Room
          </button>
          <button
            type="button"
            class="character-preview-mode"
            :class="{ 'character-preview-mode--active': previewMode === 'grid' }"
            @click="setPreviewMode('grid')"
          >
            4 directions
          </button>
        </div>
        <canvas
          ref="canvasEl"
          :width="previewMode === 'room' ? ROOM_WIDTH : 4 * CELL_WIDTH"
          :height="previewMode === 'room' ? ROOM_HEIGHT : cellHeight"
          :aria-label="
            previewMode === 'room'
              ? 'Character walking around a small room'
              : 'Four-direction preview'
          "
        />
        <div v-if="previewMode === 'grid'" class="character-directions">
          <span v-for="direction in DIRECTIONS" :key="direction">{{ direction }}</span>
        </div>
      </div>

      <div v-if="!previewOnly" class="character-controls">
        <div class="character-set-row">
          <label class="character-set">
            <span>Set</span>
            <select :value="setId" :disabled="sets.length === 0" @change="onSetChange">
              <option v-for="entry in sets" :key="entry.id" :value="entry.id">
                {{ entry.name || SET_LABELS[entry.id] || entry.id }}
              </option>
            </select>
          </label>
          <button
            type="button"
            class="character-random"
            title="Randomize layers (set unchanged)"
            aria-label="Randomize layers"
            @click="randomizeLayers"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <rect x="2" y="2" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.4" />
              <circle cx="5" cy="5" r="1.15" fill="currentColor" />
              <circle cx="11" cy="5" r="1.15" fill="currentColor" />
              <circle cx="8" cy="8" r="1.15" fill="currentColor" />
              <circle cx="5" cy="11" r="1.15" fill="currentColor" />
              <circle cx="11" cy="11" r="1.15" fill="currentColor" />
            </svg>
          </button>
        </div>

        <div class="character-layers">
          <div v-for="layer in visibleLayers" :key="layer.folder" class="character-layer">
            <span class="character-layer-name" :title="layer.folder">
              {{ layerLabel(layer.folder) }}
            </span>
            <button
              type="button"
              class="character-layer-choice"
              :title="selectedFile(layer) ? displayName(selectedFile(layer)) : 'Choose an image'"
              @click="openPicker(layer.folder)"
            >
              <LayerThumb
                v-if="selectedFile(layer)"
                :url="selectedUrl(layer)"
                :backed="layer.backed"
                :size="18"
              />
              <span class="character-layer-file">
                {{ selectedFile(layer) ? displayName(selectedFile(layer)) : 'Choose…' }}
              </span>
            </button>
            <button
              type="button"
              class="character-layer-edit"
              :disabled="!selectedFile(layer)"
              title="Edit this image"
              @click="editLayer(layer)"
            >
              ✎
            </button>
          </div>
        </div>
      </div>
    </div>

    <LayerPicker
      v-if="pickerLayer"
      :title="`${layerLabel(pickerLayer.folder)} · ${pickerOptions.length} choices`"
      :value="
        selection[pickerLayer.folder] ?? effectiveSelection[pickerLayer.folder] ?? ''
      "
      :options="pickerOptions"
      @select="choose"
      @close="pickerFolder = null"
    />
  </section>
</template>

<style scoped>
.character-editor {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 6px;
  background: transparent;
}

.character-editor--dialog {
  background: var(--ed-surface-2);
}

.character-editor-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
}

.character-editor h3 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(11px * var(--editor-text-scale, 1));
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.character-editor-head p {
  margin: 4px 0 0;
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.character-editor--dialog .character-editor-body {
  flex-direction: column;
  align-items: center;
}

.character-editor--dialog .character-preview {
  width: min(100%, 520px);
}

.character-editor--dialog .character-controls {
  width: 100%;
}

.character-editor--dialog .character-set-row {
  display: flex;
  width: 100%;
  justify-content: center;
}

.character-editor--dialog .character-layers {
  width: 100%;
}

.character-editor--preview {
  padding: 0;
  border: 0;
  background: transparent;
}

.character-editor--preview .character-editor-body {
  display: block;
}

.character-editor--preview .character-preview {
  width: auto;
  padding: 0;
  border: 0;
  background: transparent;
}

.character-editor--preview .character-preview canvas {
  width: auto;
  max-width: 100%;
}

.character-controls {
  display: flex;
  min-width: 0;
  flex: 1 1 340px;
  flex-direction: column;
  gap: 12px;
}

.character-set-row {
  display: flex;
  align-items: center;
  gap: 7px;
}

.character-set {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.character-random {
  display: inline-grid;
  width: 26px;
  height: 26px;
  place-items: center;
  padding: 0;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-accent);
  cursor: pointer;
}

.character-random:hover {
  border-color: var(--ed-accent);
  background: var(--ed-button-bg);
}

.character-random svg {
  width: 16px;
  height: 16px;
}

.character-editor select {
  min-width: 0;
  padding: 3px 6px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.character-editor select:focus {
  outline: 1px solid var(--ed-accent);
  outline-offset: 1px;
}

.character-editor-state {
  margin: 0;
  padding: 18px;
  border: 1px dashed var(--ed-border-soft);
  border-radius: 5px;
  color: var(--ed-text-faint);
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-align: center;
}

.character-editor-state--error {
  border-color: #7a2d2d;
  color: var(--ed-danger);
}

.character-editor-body {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 16px;
}

.character-preview {
  flex: 0 0 auto;
  width: 396px;
  max-width: 100%;
  padding: 6px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 4px;
  background: var(--ed-surface-2);
}

.character-preview--grid {
  background: repeating-conic-gradient(
    var(--ed-surface-1) 0 25%,
    var(--ed-surface-2) 0 50%
  ) 0 0 / 12px 12px;
}

.character-preview--room {
  background: var(--ed-surface-2);
}

.character-preview-modes {
  display: flex;
  gap: 4px;
  margin-bottom: 6px;
}

.character-preview-mode {
  padding: 2px 8px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.character-preview-mode:hover {
  border-color: var(--ed-border-accent);
}

.character-preview-mode--active {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.character-preview canvas {
  display: block;
  width: 100%;
  height: auto;
  image-rendering: pixelated;
}

.character-directions {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  width: 100%;
  margin-top: 5px;
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-align: center;
}

.character-layers {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 5px 12px;
  min-width: 0;
}

.character-layer {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) 28px;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.character-layer-name {
  overflow: hidden;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.character-layer-choice {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 3px 6px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-align: left;
  cursor: pointer;
}

.character-layer-choice:hover {
  border-color: var(--ed-border-accent);
}

.character-layer-file {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.character-layer-edit {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(13px * var(--editor-text-scale, 1));
  line-height: 1;
  cursor: pointer;
}

.character-layer-edit:hover:not(:disabled) {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.character-layer-edit:disabled {
  opacity: 0.35;
  cursor: default;
}
</style>
