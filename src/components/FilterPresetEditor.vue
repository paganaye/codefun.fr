<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import type { GameEffectAsset } from '@/game/api'
import {
  CALIBRATION_HEIGHT,
  CALIBRATION_WIDTH,
  calibrationImage,
} from '@/game/calibrationImage'
import {
  applyFilterOpsToCanvas,
  applyFilterOpsToSheet,
  type FilterOp,
} from '@/game/imageFilters'
import AccordionSection from '@/components/AccordionSection.vue'
import AddMenu, { type AddMenuItem } from '@/components/AddMenu.vue'
import PaletteColorPicker from '@/components/PaletteColorPicker.vue'
import RowActionButton from '@/components/RowActionButton.vue'
import EditorSaveAsDialog from '@/components/EditorSaveAsDialog.vue'
import PreviewSourceControl from '@/components/PreviewSourceControl.vue'
import type { PreviewAsset, PreviewSourceSelection } from '@/components/previewSource'
import { extractVariantRow } from '@/components/previewCanvas'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { useEditorDocumentGuard } from '@/editor/editorDocuments'

const props = defineProps<{
  preset: GameEffectAsset | null
  proposedId: string
  assets: PreviewAsset[]
  save: (meta: GameEffectAsset) => Promise<GameEffectAsset | null>
  allocateId: () => string
  /** Deletes the preset file when it exists, then closes the tab. */
  remove?: (id: string, existing: boolean) => Promise<boolean>
  /** Workspace tab id, used by the shared close guard. */
  tabId?: string
}>()

const emit = defineEmits<{ rekey: [oldId: string, newId: string] }>()

const name = ref('New filter')
const ops = ref<FilterOp[]>([])
const previewMode = ref<'calibration' | 'asset'>('calibration')
const previewAssetId = ref('')
const previewVariant = ref(0)
const deleteDialogOpen = ref(false)
let applyingSave = false
const openOps = ref<boolean[]>([])
const previewBeforeCanvas = ref<HTMLCanvasElement | null>(null)
const previewAfterCanvas = ref<HTMLCanvasElement | null>(null)
const saveAsDialogOpen = ref(false)
const saveAsNameDraft = ref('')
let previewRequest = 0

const currentId = ref(props.preset?.id ?? props.proposedId)
const {
  schedule: scheduleAutoSave,
  flush: flushAutoSave,
  cancel: cancelAutoSave,
} = useDebouncedSave({
  delay: 500,
  label: () => `filter preset "${currentId.value}"`,
  save: async () => persistFilter(currentId.value, name.value),
})
const selectedPreviewAsset = computed(
  () => props.assets.find((asset) => asset.id === previewAssetId.value) ?? null,
)
const previewSource = computed<PreviewSourceSelection>({
  get: () => ({
    mode: previewMode.value,
    assetId: previewAssetId.value,
    variant: previewVariant.value,
  }),
  set: (value) => {
    previewMode.value = value.mode
    previewAssetId.value = value.assetId
    previewVariant.value = value.variant
  },
})

const OP_LABELS: Record<FilterOp['type'], string> = {
  adjust: 'Hue / Contrast / Luminance',
  replace_color: 'Replace color',
  pixelate: 'Pixelate',
  rotate: 'Rotate',
  dither: 'Dither',
}

const OP_ICONS: Record<string, string[]> = {
  adjust: ['M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Z', 'M8 2v12M2 8h12'],
  replace_color: ['M8 2 4 8a4 4 0 1 0 8 0L8 2Z', 'M8 9v3'],
  pixelate: ['M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z'],
  rotate: ['M13 8a5 5 0 1 1-1.5-3.5', 'M13 3v3h-3'],
  dither: ['M2 2h4v4H2zM10 2h4v4h-4zM6 6h4v4H6zM2 10h4v4H2zM10 10h4v4h-4z'],
}

const OP_OPTIONS: Array<{
  id: string
  label: string
  iconPaths: string[]
  create: () => FilterOp
}> = [
  {
    id: 'adjust',
    label: 'Hue / Contrast / Luminance',
    iconPaths: OP_ICONS.adjust!,
    create: () => ({ type: 'adjust', hue: 0, contrast: 0, luminance: 0 }),
  },
  {
    id: 'replace_color',
    label: 'Replace color',
    iconPaths: OP_ICONS.replace_color!,
    create: () => ({
      type: 'replace_color',
      mappings: [{ from: '#de6655', to: '#4a65dc' }],
    }),
  },
  {
    id: 'pixelate',
    label: 'Pixelate',
    iconPaths: OP_ICONS.pixelate!,
    create: () => ({ type: 'pixelate', size: 2 }),
  },
  {
    id: 'rotate',
    label: 'Rotate',
    iconPaths: OP_ICONS.rotate!,
    create: () => ({ type: 'rotate', angle: 90 }),
  },
  {
    id: 'dither',
    label: 'Dither',
    iconPaths: OP_ICONS.dither!,
    create: () => ({ type: 'dither', mode: 'bayer2' }),
  },
]

function opLabel(op: FilterOp): string {
  if (op.type === 'dither') {
    const mode =
      op.mode === 'bayer2'
        ? '2×2'
        : op.mode === 'bayer3'
          ? '3×3'
          : op.mode === 'bayer4'
            ? '4×4'
            : 'nearest'
    return `Dither ${mode}`
  }
  return OP_LABELS[op.type]
}

function cloneOps(source: FilterOp[]): FilterOp[] {
  return source.map((op) =>
    op.type === 'replace_color'
      ? { ...op, mappings: op.mappings.map((mapping) => ({ ...mapping })) }
      : { ...op },
  )
}

function resetFromPreset(): void {
  const preset = props.preset
  name.value = preset?.name ?? 'New filter'
  ops.value = preset?.ops?.length
    ? cloneOps(preset.ops)
    : [{ type: 'adjust', hue: 0, contrast: 0, luminance: 0 }]
  openOps.value = ops.value.map((_, index) => index === 0)
  const preview = preset?.preview
  if (preview?.asset && props.assets.some((asset) => asset.id === preview.asset)) {
    previewMode.value = 'asset'
    previewAssetId.value = preview.asset
    previewVariant.value = typeof preview.variant === 'number' ? preview.variant : 0
  } else {
    previewMode.value = 'calibration'
    previewAssetId.value = ''
    previewVariant.value = 0
  }
}

watch(previewMode, (mode) => {
  if (mode !== 'asset' || previewAssetId.value) return
  previewAssetId.value = props.assets[0]?.id ?? ''
})

resetFromPreset()

watch(
  [name, ops, previewMode, previewAssetId, previewVariant],
  () => {
    if (!applyingSave) scheduleAutoSave()
  },
  { deep: true },
)

function addOp(op: FilterOp): void {
  ops.value.push(op)
  openOps.value.push(true)
}

function addOption(id: string): void {
  const option = OP_OPTIONS.find((entry) => entry.id === id)
  if (option) addOp(option.create())
}

const addOpItems = computed<AddMenuItem[]>(() =>
  OP_OPTIONS.map((option) => ({
    id: option.id,
    label: option.label,
    iconPaths: option.iconPaths,
  })),
)

function onAddOpSelect(id: string): void {
  addOption(id)
}

function addReplaceMapping(op: FilterOp): void {
  if (op.type !== 'replace_color') return
  op.mappings.push({ from: '#000000', to: '#ffffff' })
}

function removeReplaceMapping(op: FilterOp, index: number): void {
  if (op.type !== 'replace_color' || op.mappings.length <= 1) return
  op.mappings.splice(index, 1)
}

function removeOp(index: number): void {
  ops.value.splice(index, 1)
  openOps.value.splice(index, 1)
}

function moveOp(index: number, delta: number): void {
  const next = index + delta
  if (next < 0 || next >= ops.value.length) return
  const [item] = ops.value.splice(index, 1)
  const [open] = openOps.value.splice(index, 1)
  if (item) ops.value.splice(next, 0, item)
  if (open !== undefined) openOps.value.splice(next, 0, open)
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Image unavailable'))
    image.src = url
  })
}

function fillCheckerboard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  const cell = 10
  for (let y = 0; y < height; y += cell) {
    for (let x = 0; x < width; x += cell) {
      ctx.fillStyle = ((x / cell + y / cell) % 2 === 0) ? '#d2d2d2' : '#9b9b9b'
      ctx.fillRect(x, y, cell, cell)
    }
  }
}

function drawPreview(
  target: HTMLCanvasElement,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
): void {
  const ctx = target.getContext('2d')
  if (!ctx) return
  ctx.imageSmoothingEnabled = false
  fillCheckerboard(ctx, target.width, target.height)
  const scale = Math.min(
    (target.width - 16) / Math.max(1, sourceWidth),
    (target.height - 16) / Math.max(1, sourceHeight),
  )
  const width = Math.max(1, Math.round(sourceWidth * scale))
  const height = Math.max(1, Math.round(sourceHeight * scale))
  const left = Math.round((target.width - width) / 2)
  const top = Math.round((target.height - height) / 2)
  ctx.drawImage(source, 0, 0, sourceWidth, sourceHeight, left, top, width, height)
}

async function renderPreview(): Promise<void> {
  const before = previewBeforeCanvas.value
  const after = previewAfterCanvas.value
  if (!before || !after) return
  const token = ++previewRequest
  const asset = previewMode.value === 'asset' ? selectedPreviewAsset.value : null
  if (asset) {
    try {
      const image = await loadImage(asset.url)
      if (token !== previewRequest) return
      const variant = Math.min(
        Math.max(0, Math.round(Number(previewVariant.value) || 0)),
        Math.max(0, asset.variants - 1),
      )
      const row = extractVariantRow(image, asset, variant)
      const filtered = applyFilterOpsToSheet(
        row,
        { w: asset.w, h: asset.h, anim: asset.anim, variants: 1 },
        ops.value,
      )
      drawPreview(before, row, row.width, row.height)
      drawPreview(after, filtered, filtered.width, filtered.height)
      return
    } catch {
      // Fall back to the calibration card.
    }
  }
  if (token !== previewRequest) return
  const calibration = calibrationImage()
  const filtered = applyFilterOpsToCanvas(
    calibration,
    CALIBRATION_WIDTH,
    CALIBRATION_HEIGHT,
    ops.value,
  )
  drawPreview(before, calibration, CALIBRATION_WIDTH, CALIBRATION_HEIGHT)
  drawPreview(after, filtered, filtered.width, filtered.height)
}

watch(
  [ops, previewMode, previewAssetId, previewVariant],
  () => {
    void renderPreview()
  },
  { deep: true },
)

onMounted(() => {
  void renderPreview()
})

async function persistFilter(id: string, rawName: string): Promise<boolean> {
  const trimmed = rawName.trim()
  if (!trimmed) {
    console.error('[autosave] filter preset not saved: a name is required')
    return false
  }
  if (!ops.value.length) {
    console.error('[autosave] filter preset not saved: add at least one operation')
    return false
  }
  const previousId = currentId.value
  const preview = previewMode.value === 'asset' && previewAssetId.value
    ? {
        asset: previewAssetId.value,
        ...(previewVariant.value > 0 ? { variant: previewVariant.value } : {}),
      }
    : undefined
  const meta: GameEffectAsset = {
    format: 'codefun-effect@1',
    id,
    name: trimmed.slice(0, 80),
    kind: 'filter',
    duration: 0,
    ops: cloneOps(ops.value),
    ...(preview ? { preview } : {}),
  }
  try {
    const saved = await props.save(meta)
    if (!saved) {
      console.error(`[autosave] filter preset "${id}" failed`)
      return false
    }
    applyingSave = true
    currentId.value = saved.id
    name.value = saved.name
    await nextTick()
    applyingSave = false
    if (saved.id !== previousId) emit('rekey', previousId, saved.id)
    return true
  } catch (cause) {
    applyingSave = false
    console.error(`[autosave] filter preset "${id}" failed`, cause)
    return false
  }
}

function openSaveAsDialog(): void {
  saveAsNameDraft.value = name.value
  saveAsDialogOpen.value = true
}

function requestDelete(): void {
  if (!props.remove) return
  deleteDialogOpen.value = true
}

async function confirmDelete(): Promise<void> {
  deleteDialogOpen.value = false
  if (!props.remove) return
  cancelAutoSave()
  await props.remove(currentId.value, Boolean(props.preset))
}

async function confirmSaveAs(): Promise<boolean> {
  const nextName = saveAsNameDraft.value.trim() || name.value.trim() || 'New filter'
  saveAsDialogOpen.value = false
  await flushAutoSave()
  const saved = await persistFilter(props.allocateId(), nextName)
  if (saved) cancelAutoSave()
  return saved
}

useEditorDocumentGuard(
  () => props.tabId,
  {
    flush: () => flushAutoSave(),
    discard: () => cancelAutoSave(),
    getName: () => name.value,
    setName: (value) => {
      name.value = value.slice(0, 80)
    },
    duplicate: () => openSaveAsDialog(),
    remove: () => requestDelete(),
    canDuplicate: () => true,
    canRemove: () => true,
    getKind: () => 'Image filter',
  },
)
</script>

<template>
  <div class="filter-editor">

    <div class="filter-editor-body">
      <section class="filter-ops-pane">
        <div class="filter-ops-head">
          <strong>Operations</strong>
          <div class="filter-ops-head-right">
            <span>{{ ops.length }}</span>
            <AddMenu :items="addOpItems" @select="onAddOpSelect" />
          </div>
        </div>
        <p v-if="!ops.length" class="filter-ops-empty">No operation yet.</p>
        <AccordionSection
          v-for="(op, index) in ops"
          :key="`op-${index}`"
          :open="openOps[index] === true"
          @update:open="openOps[index] = $event"
        >
          <template #header>
            <div class="filter-op-header">
              <span class="filter-op-title">{{ index + 1 }}. {{ opLabel(op) }}</span>
              <div class="filter-op-move">
                <RowActionButton
                  title="Move up"
                  aria-label="Move up"
                  :disabled="index === 0"
                  @click.stop="moveOp(index, -1)"
                >
                  ↑
                </RowActionButton>
                <RowActionButton
                  title="Move down"
                  aria-label="Move down"
                  :disabled="index === ops.length - 1"
                  @click.stop="moveOp(index, 1)"
                >
                  ↓
                </RowActionButton>
                <RowActionButton
                  danger
                  title="Remove"
                  aria-label="Remove"
                  @click.stop="removeOp(index)"
                >
                  ×
                </RowActionButton>
              </div>
            </div>
          </template>
          <div class="filter-op-body">
          <template v-if="op.type === 'adjust'">
            <label class="filter-op-field">
              <span>Hue</span>
              <div class="filter-op-range">
                <input v-model.number="op.hue" type="range" min="-180" max="180" step="1" />
                <input v-model.number="op.hue" type="number" min="-180" max="180" step="1" />
              </div>
            </label>
            <label class="filter-op-field">
              <span>Contrast</span>
              <div class="filter-op-range">
                <input v-model.number="op.contrast" type="range" min="-100" max="100" step="1" />
                <input v-model.number="op.contrast" type="number" min="-100" max="100" step="1" />
              </div>
            </label>
            <label class="filter-op-field">
              <span>Luminance</span>
              <div class="filter-op-range">
                <input v-model.number="op.luminance" type="range" min="-100" max="100" step="1" />
                <input v-model.number="op.luminance" type="number" min="-100" max="100" step="1" />
              </div>
            </label>
          </template>
          <template v-else-if="op.type === 'replace_color'">
            <p class="filter-op-hint">
              Matches the nearest palette color in OKLab to each pixel.
            </p>
            <div
              v-for="(mapping, mappingIndex) in op.mappings"
              :key="`mapping-${mappingIndex}`"
              class="filter-mapping"
            >
              <label class="filter-op-field">
                <span>From palette</span>
                <PaletteColorPicker v-model="mapping.from" />
              </label>
              <label class="filter-op-field">
                <span>To palette</span>
                <PaletteColorPicker v-model="mapping.to" align="right" />
              </label>
              <button
                type="button"
                class="filter-mapping-remove"
                title="Remove color"
                aria-label="Remove color"
                :disabled="op.mappings.length <= 1"
                @click="removeReplaceMapping(op, mappingIndex)"
              >
                ×
              </button>
            </div>
            <button
              type="button"
              class="filter-op-add-mapping"
              @click="addReplaceMapping(op)"
            >
              + Add color
            </button>
          </template>
          <template v-else-if="op.type === 'dither'">
            <label class="filter-op-field">
              <span>Matrix</span>
              <select v-model="op.mode">
                <option value="bayer2">Bayer 2×2</option>
                <option value="bayer3">Bayer 3×3</option>
                <option value="bayer4">Bayer 4×4</option>
                <option value="nearest">Nearest color</option>
              </select>
            </label>
          </template>
          <template v-else-if="op.type === 'pixelate'">
            <label class="filter-op-field">
              <span>Block size (px)</span>
              <input v-model.number="op.size" type="number" min="1" max="64" step="1" />
            </label>
          </template>
          <template v-else-if="op.type === 'rotate'">
            <label class="filter-op-field">
              <span>Angle</span>
              <select v-model.number="op.angle">
                <option :value="90">90°</option>
                <option :value="180">180°</option>
                <option :value="270">270°</option>
              </select>
            </label>
          </template>
          </div>
        </AccordionSection>
      </section>
      <section class="filter-preview-pane">
        <div class="filter-preview-head">
          <strong>Preview</strong>
        </div>
        <PreviewSourceControl v-model="previewSource" :assets="assets" />
        <div class="filter-preview-grid">
          <figure>
            <canvas ref="previewBeforeCanvas" class="filter-preview-canvas" width="420" height="260" />
            <figcaption>Before</figcaption>
          </figure>
          <figure>
            <canvas ref="previewAfterCanvas" class="filter-preview-canvas" width="420" height="260" />
            <figcaption>After</figcaption>
          </figure>
        </div>
        <p class="filter-preview-hint">
          The preview applies the preset to every frame and variant of the sheet.
        </p>
      </section>

    </div>

    <EditorSaveAsDialog
      :open="saveAsDialogOpen"
      v-model="saveAsNameDraft"
      title="Duplicate filter"
      @cancel="saveAsDialogOpen = false"
      @confirm="confirmSaveAs"
    />

    <ConfirmDialog
      :open="deleteDialogOpen"
      title="Delete filter preset"
      :message="`Delete « ${name || currentId} » from the Effects library?`"
      confirm-label="Delete"
      cancel-label="Cancel"
      danger
      @confirm="confirmDelete"
      @cancel="deleteDialogOpen = false"
    />
  </div>
</template>

<style scoped>
.filter-editor {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  gap: 10px;
  padding: 10px;
  overflow: auto;
  color: var(--ed-text);
}

.filter-editor-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--ed-border);
}

.filter-editor-title {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.filter-editor-title strong {
  color: var(--ed-accent);
  font-size: calc(13px * var(--editor-text-scale, 1));
}

.filter-editor-title small {
  overflow: hidden;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, SFMono-Regular, monospace;
  text-overflow: ellipsis;
}

.filter-editor-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
}

.filter-bar-action {
  min-width: 64px;
  gap: 5px;
}

.filter-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1500;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(3 6 18 / 78%);
}

.filter-dialog {
  display: flex;
  width: min(360px, 100%);
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 8px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  box-shadow: 0 18px 60px rgb(0 0 0 / 65%);
}

.filter-dialog strong {
  color: var(--ed-accent);
  font-size: calc(16px * var(--editor-text-scale, 1));
}

.filter-dialog label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.filter-dialog input {
  padding: 7px 8px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(13px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.filter-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.filter-dialog-actions button {
  min-height: 32px;
  padding: 0 11px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.filter-dialog-actions button:last-child {
  color: var(--ed-accent);
  font-weight: 600;
}

.filter-editor-error {
  margin: 0;
  padding: 6px 8px;
  border: 1px solid #a54a5c;
  border-radius: 4px;
  background: #4b1824;
  color: var(--ed-danger-soft);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.filter-editor-name label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.filter-editor-name input,
.filter-preview-head select,
.filter-preview-asset select,
.filter-preview-asset input,
.filter-op-field input[type='number'],
.filter-op-field select {
  padding: 5px 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.filter-editor-body {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 12px;
}

.filter-preview-pane,
.filter-ops-pane {
  display: flex;
  min-width: 0;
  flex: 1 1 260px;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-2);
}

.filter-preview-head,
.filter-ops-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.filter-ops-head span {
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.filter-ops-head-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.filter-preview-asset {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 8px;
}

.filter-preview-asset select {
  min-width: 58px;
}

.filter-preview-asset label {
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.filter-preview-asset input {
  width: 58px;
}

.filter-preview-asset-button {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1));
  font-family: system-ui, sans-serif;
  text-align: left;
  cursor: pointer;
}

.filter-preview-asset-button:hover {
  border-color: var(--ed-accent);
}

.filter-preview-asset-button > span:last-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.filter-preview-asset-empty {
  display: grid;
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  place-items: center;
  border: 1px dashed var(--ed-border-control);
  border-radius: 4px;
  color: var(--ed-text-muted);
}

.filter-preview-variant-picker {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
}

.filter-preview-variant-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.filter-preview-variant {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text-muted);
  font-size: calc(9px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.filter-preview-variant:hover,
.filter-preview-variant--selected {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.filter-preview-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.filter-preview-grid figure {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
  margin: 0;
}

.filter-preview-grid figcaption {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
}

.filter-preview-canvas {
  display: block;
  width: 100%;
  max-height: 320px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-bg);
  image-rendering: pixelated;
  object-fit: contain;
}

@media (max-width: 620px) {
  .filter-preview-grid {
    grid-template-columns: 1fr;
  }
}

.filter-preview-hint,
.filter-ops-empty {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  line-height: 1.4;
}

.filter-op-header {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.filter-op-title {
  overflow: hidden;
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.filter-op-move {
  display: flex;
  flex: 0 0 auto;
  gap: 3px;
}

.filter-op-field {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.filter-op-range {
  display: flex;
  align-items: center;
  gap: 6px;
}

.filter-op-range input[type='range'] {
  min-width: 0;
  flex: 1;
  accent-color: var(--ed-accent);
}

.filter-op-range input[type='number'] {
  width: 60px;
}

.filter-op-hint {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  line-height: 1.4;
}

.filter-mapping {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}

.filter-mapping .filter-op-field {
  flex: 1;
}

.filter-mapping-remove {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(14px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.filter-mapping-remove:disabled {
  opacity: 0.35;
  cursor: default;
}

.filter-mapping-remove:hover:not(:disabled) {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.filter-op-add-mapping {
  align-self: flex-start;
  padding: 4px 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.filter-op-add-mapping:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}
</style>
