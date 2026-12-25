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
import FilterOperationsPanel from '@/components/FilterOperationsPanel.vue'
import EditorSaveAsDialog from '@/components/EditorSaveAsDialog.vue'
import PreviewSourceControl from '@/components/PreviewSourceControl.vue'
import type { PreviewAsset, PreviewSourceSelection } from '@/components/previewSource'
import { extractVariantRow } from '@/components/previewCanvas'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { useEditorDocumentGuard } from '@/editor/editorDocuments'
import { cloneFilterOps } from '@/components/filterOps'
import type { UsageFilter } from '@/game/codefunPng'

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

function resetFromPreset(): void {
  const preset = props.preset
  name.value = preset?.name ?? 'New filter'
  ops.value = preset?.ops?.length
    ? cloneFilterOps(preset.ops)
    : [{ type: 'adjust', hue: 0, saturation: 0, contrast: 0, luminance: 0 }]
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

function onOpsUpdate(value: UsageFilter[]): void {
  ops.value = value.filter((entry): entry is FilterOp => !('preset' in entry))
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
    ops: cloneFilterOps(ops.value),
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
      <FilterOperationsPanel
        :model-value="ops"
        open-first
        @update:model-value="onOpsUpdate"
      />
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
.filter-preview-asset input {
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

.filter-preview-pane {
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

.filter-preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: calc(12px * var(--editor-text-scale, 1));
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

.filter-preview-hint {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  line-height: 1.4;
}

</style>
