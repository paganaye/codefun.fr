<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  autocompletion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete'
import { minimalSetup } from 'codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { oneDark } from '@codemirror/theme-one-dark'
import {
  openSearchPanel,
  search,
  searchKeymap,
} from '@codemirror/search'
import {
  Decoration,
  EditorView,
  GutterMarker,
  ViewPlugin,
  WidgetType,
  gutter,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import type {
  ScriptAssetAction,
  ScriptCompletionAsset,
  ScriptCursorInfo,
  ScriptFunctionTarget,
  ScriptStringRef,
  ScriptTestRequest,
} from '@/components/scriptEditor'

const props = defineProps<{
  value: string
  placeholder?: string
  readonly?: boolean
  assets?: ScriptCompletionAsset[]
  breakpoints?: number[]
  breakableLines?: number[]
  pausedLine?: number | null
  debugPaused?: boolean
}>()

const emit = defineEmits<{
  change: [value: string]
  cursor: [context: ScriptCursorInfo]
  assetAction: [action: ScriptAssetAction, ref: ScriptStringRef]
  itemAction: [ref: ScriptStringRef]
  runFunction: [request: ScriptTestRequest]
  functionCursor: [request: ScriptFunctionTarget | null]
  toggleBreakpoint: [line: number]
}>()
const host = ref<HTMLDivElement | null>(null)
let view: EditorView | null = null
type ScriptEditorState = EditorView['state']

const theme = EditorView.theme(
  {
    '&': {
      backgroundColor: '#0b1026',
      color: '#e8eeff',
      fontSize: '13px',
    },
    '.cm-editor': { backgroundColor: '#0b1026' },
    '.cm-scroller': {
      fontFamily: "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, monospace",
      lineHeight: '1.55',
      overflow: 'visible',
    },
    '.cm-content': { padding: '6px 0' },
    '.cm-line': { padding: '0 8px' },
    '.cm-gutters': {
      display: 'flex',
      background: '#0b1026',
      color: '#6078b8',
      borderRight: '1px solid #1c2850',
    },
    '.cm-lineNumbers .cm-gutterElement': {
      padding: '0 6px 0 4px',
      minWidth: '22px',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
      backgroundColor: '#2a3f88',
    },
    '.cm-cursor': { borderLeftColor: '#f5d76e' },
    '.cm-activeLine': {
      backgroundColor: 'rgb(90 120 230 / 22%)',
      boxShadow: 'inset 2px 0 0 #f5d76e',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#1b2a5e',
      color: '#fff6ce',
    },
    '.cm-breakpoint-gutter': {
      width: '14px',
      background: 'var(--ed-surface-1)',
      color: 'var(--ed-text-muted)',
    },
    '.cm-breakpoint-gutter .cm-gutterElement': {
      cursor: 'pointer',
    },
    '.cm-breakpoint-dot': {
      display: 'block',
      width: '8px',
      height: '8px',
      margin: '4px auto 0',
      borderRadius: '50%',
      background: 'var(--ed-danger-strong)',
      boxShadow: '0 0 0 1px var(--ed-danger-border)',
    },
    '.cm-paused-line': {
      backgroundColor: 'color-mix(in srgb, var(--ed-accent) 24%, transparent)',
      boxShadow: 'inset 2px 0 0 var(--ed-accent)',
    },
    '.cm-tooltip': {
      backgroundColor: '#101a44',
      border: '1px solid #3a5ac0',
      color: '#e8eeff',
    },
    '.cm-panels': {
      backgroundColor: 'var(--ed-surface-3)',
      color: 'var(--ed-text)',
    },
    '.cm-panels.cm-panels-top': {
      borderBottom: '1px solid var(--ed-border-accent)',
    },
    '.cm-panels.cm-panels-bottom': {
      borderTop: '1px solid var(--ed-border-accent)',
    },
    '.cm-panel.cm-search': {
      padding: '8px 36px 8px 10px',
      fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
      fontSize: '13px',
      lineHeight: '1.4',
    },
    '.cm-panel.cm-search input.cm-textfield': {
      minWidth: '220px',
      padding: '6px 9px',
      border: '1px solid var(--ed-border-control)',
      borderRadius: '4px',
      background: 'var(--ed-surface-1)',
      color: 'var(--ed-text)',
      font: '13px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      outline: 'none',
    },
    '.cm-panel.cm-search input.cm-textfield:focus': {
      borderColor: 'var(--ed-accent)',
    },
    '.cm-panel.cm-search .cm-button': {
      minHeight: '30px',
      margin: '0 6px 0 0',
      padding: '4px 11px',
      border: '1px solid var(--ed-border-accent)',
      borderRadius: '4px',
      background: 'var(--ed-surface-4)',
      backgroundImage: 'none',
      color: 'var(--ed-text-soft)',
      font: '12px system-ui, sans-serif',
      cursor: 'pointer',
    },
    '.cm-panel.cm-search .cm-button:hover': {
      borderColor: 'var(--ed-accent)',
      background: 'var(--ed-button-bg)',
      color: 'var(--ed-accent)',
    },
    '.cm-panel.cm-search label': {
      margin: '4px 10px 4px 0',
      color: 'var(--ed-text-muted)',
      fontSize: '12px',
    },
    '.cm-panel.cm-search input[type=checkbox]': {
      accentColor: 'var(--ed-accent)',
    },
    '.cm-panel.cm-search [name=close]': {
      top: '4px',
      right: '6px',
      display: 'grid',
      width: '26px',
      height: '26px',
      placeItems: 'center',
      borderRadius: '4px',
      background: 'transparent',
      color: 'var(--ed-text-muted)',
      fontSize: '20px',
      lineHeight: '1',
      cursor: 'pointer',
    },
    '.cm-panel.cm-search [name=close]:hover': {
      background: 'var(--ed-button-bg)',
      color: 'var(--ed-accent)',
    },
    '.cm-searchMatch': {
      backgroundColor: 'color-mix(in srgb, var(--ed-accent) 35%, transparent)',
      borderRadius: '2px',
    },
    '.cm-searchMatch.cm-searchMatch-selected': {
      backgroundColor: 'var(--ed-accent)',
      color: 'var(--ed-surface-1)',
    },
  },
  { dark: true },
)

const neutralAssetMark = Decoration.mark({ class: 'cm-script-asset cm-script-asset--neutral' })
const knownAssetMark = Decoration.mark({ class: 'cm-script-asset cm-script-asset--known' })
const unknownAssetMark = Decoration.mark({ class: 'cm-script-asset cm-script-asset--unknown' })

const PLAY_CALL = /\b(play|stop)\s*\(\s*(["'])([^"'\n]*)\2([^)\n]*)\)/g
const ITEM_CALL = /\b(give|take|has|item)\s*\(\s*(["'])([^"'\n]*)\2/g
const TILE_FUNCTION_LINE = /^\s*function\s+on_tile_(\d+)_(\d+)(?:_(m?\d+))?_(walk|interact)\s*\(/
const NPC_FUNCTION_LINE = /^\s*function\s+on_pnj_(\d+)_(\d+)(?:_(m?\d+))?_(spawn|interact)\s*\(/
const FUNCTION_LINE = /^\s*function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/

class ScriptAssetWidget extends WidgetType {
  constructor(
    private readonly ref: ScriptStringRef,
    private readonly known: boolean,
    private readonly run: (action: ScriptAssetAction, ref: ScriptStringRef) => void,
  ) {
    super()
  }

  eq(other: ScriptAssetWidget): boolean {
    return other.ref.from === this.ref.from && other.ref.value === this.ref.value
  }

  toDOM(): HTMLElement {
    const box = document.createElement('span')
    box.className = `cm-script-asset-actions${this.known ? '' : ' cm-script-asset-actions--unknown'}`
    const preview = document.createElement('button')
    preview.type = 'button'
    preview.className = 'cm-script-asset-button'
    preview.textContent = '▶'
    preview.title = 'Preview this asset'
    preview.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      this.run('preview', this.ref)
    })
    const change = document.createElement('button')
    change.type = 'button'
    change.className = 'cm-script-asset-button'
    change.textContent = '✎'
    change.title = 'Change this asset'
    change.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      this.run('change', this.ref)
    })
    box.append(preview, change)
    return box
  }

  ignoreEvent(): boolean {
    return true
  }
}

class ScriptItemWidget extends WidgetType {
  constructor(
    private readonly ref: ScriptStringRef,
    private readonly iconUrl: string | undefined,
    private readonly known: boolean,
    private readonly run: (ref: ScriptStringRef) => void,
  ) {
    super()
  }

  eq(other: ScriptItemWidget): boolean {
    return (
      other.ref.from === this.ref.from &&
      other.ref.value === this.ref.value &&
      other.iconUrl === this.iconUrl &&
      other.known === this.known
    )
  }

  toDOM(): HTMLElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `cm-script-item-button${this.known ? '' : ' cm-script-item-button--unknown'}`
    button.title = this.known ? 'Choose another item' : 'Unknown item: choose an item'
    if (this.iconUrl) {
      const image = document.createElement('img')
      image.src = this.iconUrl
      image.alt = ''
      button.append(image)
    } else {
      button.textContent = this.known ? '◆' : '?'
    }
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      this.run(this.ref)
    })
    return button
  }

  ignoreEvent(): boolean {
    return true
  }
}

class ScriptRunWidget extends WidgetType {
  constructor(
    private readonly request: ScriptTestRequest,
    private readonly run: (request: ScriptTestRequest) => void,
  ) {
    super()
  }

  eq(other: ScriptRunWidget): boolean {
    if (other.request.kind !== this.request.kind) return false
    if (this.request.kind === 'function') {
      return (
        other.request.kind === 'function' &&
        other.request.name === this.request.name &&
        JSON.stringify(other.request.args) === JSON.stringify(this.request.args)
      )
    }
    return (
      other.request.kind !== 'function' &&
      other.request.x === this.request.x &&
      other.request.y === this.request.y &&
      other.request.floor === this.request.floor
    )
  }

  toDOM(): HTMLElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'cm-script-run-button'
    button.textContent = '▶'
    button.title = this.request.kind === 'function'
      ? `Run ${this.request.name}(${this.request.args.map((value) => JSON.stringify(value)).join(', ')})`
      : `Run this ${this.request.kind} trigger`
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
      this.run(this.request)
    })
    return button
  }

  ignoreEvent(): boolean {
    return true
  }
}

function assetKey(): string {
  return (props.assets ?? []).map((asset) => `${asset.id}:${asset.iconUrl ?? ''}`).join('|')
}

function buildAssetDecorations(
  state: ScriptEditorState,
  assets: ScriptCompletionAsset[],
  run: (action: ScriptAssetAction, ref: ScriptStringRef) => void,
  runItem: (ref: ScriptStringRef) => void,
  runFunction: (request: ScriptTestRequest) => void,
  debugPaused: boolean,
): DecorationSet {
  const ranges = []
  for (let index = 1; index <= state.doc.lines; index += 1) {
    const line = state.doc.line(index)
    const tileMatch = TILE_FUNCTION_LINE.exec(line.text)
    if (tileMatch) {
      const [, rawX, rawY, rawFloor, rawKind] = tileMatch
      if (!rawX || !rawY || !rawKind) continue
      const floor = rawFloor
        ? rawFloor.startsWith('m')
          ? -Number(rawFloor.slice(1))
          : Number(rawFloor)
        : 0
      if (!debugPaused) {
        ranges.push(
          Decoration.widget({
            widget: new ScriptRunWidget(
              { kind: rawKind as 'walk' | 'interact', x: Number(rawX), y: Number(rawY), floor },
              runFunction,
            ),
            side: 1,
          }).range(line.to),
        )
      }
      continue
    }
    const npcMatch = NPC_FUNCTION_LINE.exec(line.text)
    if (npcMatch) {
      const [, rawX, rawY, rawFloor, rawKind] = npcMatch
      if (!rawX || !rawY || !rawKind) continue
      const floor = rawFloor
        ? rawFloor.startsWith('m')
          ? -Number(rawFloor.slice(1))
          : Number(rawFloor)
        : 0
      if (!debugPaused) {
        ranges.push(
          Decoration.widget({
            widget: new ScriptRunWidget(
              {
                kind: rawKind === 'spawn' ? 'npc-spawn' : 'npc-interact',
                x: Number(rawX),
                y: Number(rawY),
                floor,
              },
              runFunction,
            ),
            side: 1,
          }).range(line.to),
        )
      }
      continue
    }
    const functionMatch = FUNCTION_LINE.exec(line.text)
    if (!functionMatch) continue
    const [, name, rawParams] = functionMatch
    if (!name) continue
    const params = (rawParams ?? '')
      .split(',')
      .map((param) => param.trim())
      .filter(Boolean)
    let request: ScriptTestRequest | null = null
    if (params.length === 0) {
      request = { kind: 'function', name, args: [] }
    } else if (
      (name === 'on_enter_game' || name === 'on_enter_map') &&
      params.length === 1
    ) {
      request = { kind: 'function', name, args: [true] }
    }
    if (!request) continue
    if (!debugPaused) {
      ranges.push(
        Decoration.widget({
          widget: new ScriptRunWidget(request, runFunction),
          side: 1,
        }).range(line.to),
      )
    }
  }
  const assetOptions = assets.filter((asset) => asset.kind !== 'item')
  const itemOptions = new Map(
    assets.filter((asset) => asset.kind === 'item').map((asset) => [asset.id, asset] as const),
  )
  const known = new Set(assetOptions.map((asset) => asset.id))
  const text = state.doc.toString()
  for (const match of text.matchAll(PLAY_CALL)) {
    const [, call, quote, value] = match
    if (!call || !quote || value === undefined || match.index === undefined) continue
    const quoteIndex = text.indexOf(quote, match.index)
    if (quoteIndex < 0) continue
    const from = quoteIndex + 1
    const to = from + value.length
    const ref: ScriptStringRef = { call, value, from, to }
    if (!assetOptions.length) {
      ranges.push(neutralAssetMark.range(from, to))
      continue
    }
    const mark = known.has(value) ? knownAssetMark : unknownAssetMark
    ranges.push(mark.range(from, to))
    ranges.push(
      Decoration.widget({
        widget: new ScriptAssetWidget(ref, known.has(value), run),
        side: 1,
      }).range(match.index + match[0].length),
    )
  }
  for (const match of text.matchAll(ITEM_CALL)) {
    const [, call, quote, value] = match
    if (!call || !quote || value === undefined || match.index === undefined) continue
    const quoteIndex = text.indexOf(quote, match.index)
    if (quoteIndex < 0) continue
    const from = quoteIndex + 1
    const to = from + value.length
    const ref: ScriptStringRef = { call, value, from, to }
    const item = itemOptions.get(value)
    ranges.push((item ? knownAssetMark : unknownAssetMark).range(from, to))
    ranges.push(
      Decoration.widget({
        widget: new ScriptItemWidget(ref, item?.iconUrl, Boolean(item), runItem),
        side: 1,
      }).range(match.index + match[0].length),
    )
  }
  return Decoration.set(ranges, true)
}

/** Ouvre le panneau de recherche et place le curseur dans le champ Replace. */
function openReplacePanel(view: EditorView): boolean {
  openSearchPanel(view)
  const focusReplace = (): void => {
    const input = view.dom.querySelector<HTMLInputElement>('.cm-search input[name="replace"]')
    if (!input) return
    input.focus()
    input.select()
  }
  focusReplace()
  requestAnimationFrame(focusReplace)
  return true
}

const COMMANDS = [
  { label: 'message', apply: 'message("")', detail: 'Shows a message' },
  { label: 'say', apply: 'say("")', detail: 'Shows a speech bubble' },
  { label: 'think', apply: 'think("")', detail: 'Shows a temporary thought bubble' },
  { label: 'notice', apply: 'notice("")', detail: 'Shows an action notice under the player' },
  { label: 'input', apply: 'input("")', detail: 'Asks the player for an answer' },
  { label: 'give', apply: 'give("", 1)', detail: 'Gives an item' },
  { label: 'play', apply: 'play("")', detail: 'Plays a sound or effect' },
  { label: 'stop', apply: 'stop("")', detail: 'Stops a sound or effect' },
  { label: 'volume', apply: 'volume("music", 0.5)', detail: 'Reads or sets the music or sound volume' },
  { label: 'teleport', apply: 'teleport(0, 0)', detail: 'Teleports the player' },
  { label: 'wait', apply: 'wait(1)', detail: 'Waits a few seconds' },
  { label: 'walkTo', apply: 'walkTo(0, 0)', detail: 'Walks to a tile' },
  { label: 'stepAway', apply: 'stepAway(16)', detail: 'Steps away a few pixels' },
  { label: 'tile', apply: 'tile(0, 0)', detail: 'References a tile' },
] as const

function scriptCompletions(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos)
  const before = line.text.slice(0, context.pos - line.from)
  const itemCall = /\b(give|take|has|item)\s*\(\s*["'][^"']*$/.exec(before)
  if (itemCall) {
    const word = context.matchBefore(/[\w:-]*/)
    return {
      from: word?.from ?? context.pos,
      options: (props.assets ?? [])
        .filter((asset) => asset.kind === 'item')
        .map((item) => ({
          label: item.id,
          detail: item.name,
          type: 'item',
          apply: item.id,
          iconUrl: item.iconUrl,
        })),
      validFor: /^[\w:-]*$/,
    }
  }
  const assetCall = /\b(play|stop)\s*\(\s*["'][^"']*$/.exec(before)
  if (assetCall) {
    const word = context.matchBefore(/[\w-]*/)
    if (!word) return null
    return {
      from: word.from,
      options: (props.assets ?? [])
        .filter((asset) => asset.kind !== 'item')
        .map((asset) => ({
          label: asset.name,
          detail: asset.id,
          type: asset.kind === 'effect' ? 'function' : 'constant',
          apply: asset.id,
        })),
      validFor: /^[\w-]*$/,
    }
  }
  const word = context.matchBefore(/[A-Za-z_$][\w$]*/)
  if (!word || (word.from === word.to && !context.explicit)) return null
  return {
    from: word.from,
    options: COMMANDS.map((command) => ({
      label: command.label,
      detail: command.detail,
      type: 'function',
      apply: command.apply,
    })),
    validFor: /^[\w$]*$/,
  }
}

class ScriptBreakpointMarker extends GutterMarker {
  toDOM(): HTMLElement {
    const dot = document.createElement('span')
    dot.className = 'cm-breakpoint-dot'
    return dot
  }
}
const scriptBreakpointMarker = new ScriptBreakpointMarker()
const scriptPausedLineMark = Decoration.line({ class: 'cm-paused-line' })

function buildPausedLineDecoration(
  state: ScriptEditorState,
  pausedLine: number | null | undefined,
): DecorationSet {
  if (!pausedLine || pausedLine < 1 || pausedLine > state.doc.lines) {
    return Decoration.none
  }
  return Decoration.set([
    scriptPausedLineMark.range(state.doc.line(pausedLine).from),
  ], true)
}

onMounted(() => {
  if (!host.value) return
  let lastAssetKey = ''
  let lastDebugPaused = Boolean(props.debugPaused)
  const assetDecorations = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(editorView: EditorView) {
        this.decorations = buildAssetDecorations(
          editorView.state,
          props.assets ?? [],
          (action, ref) => emit('assetAction', action, ref),
          (ref) => emit('itemAction', ref),
          (request) => emit('runFunction', request),
          Boolean(props.debugPaused),
        )
        lastAssetKey = assetKey()
      }

      update(update: ViewUpdate): void {
        if (update.docChanged || assetKey() !== lastAssetKey || Boolean(props.debugPaused) !== lastDebugPaused) {
          lastAssetKey = assetKey()
          lastDebugPaused = Boolean(props.debugPaused)
          this.decorations = buildAssetDecorations(
            update.state,
            props.assets ?? [],
            (action, ref) => emit('assetAction', action, ref),
            (ref) => emit('itemAction', ref),
            (request) => emit('runFunction', request),
            Boolean(props.debugPaused),
          )
        }
      }
    },
    { decorations: (plugin) => plugin.decorations },
  )
  const breakpointDecorations = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = buildPausedLineDecoration(view.state, props.pausedLine)
      }

      update(update: ViewUpdate): void {
        this.decorations = buildPausedLineDecoration(update.state, props.pausedLine)
      }
    },
    { decorations: (plugin) => plugin.decorations },
  )
  const breakpointGutter = gutter({
    class: 'cm-breakpoint-gutter',
    lineMarker(view, line) {
      const lineNumber = view.state.doc.lineAt(line.from).number
      return props.breakpoints?.includes(lineNumber) ? scriptBreakpointMarker : null
    },
    lineMarkerChange: () => true,
    domEventHandlers: {
      mousedown(view, line, event) {
        if ((event as MouseEvent).button !== 0) return false
        const lineNumber = view.state.doc.lineAt(line.from).number
        const hasBreakpoint = props.breakpoints?.includes(lineNumber) ?? false
        if (!hasBreakpoint && !props.breakableLines?.includes(lineNumber)) return false
        emit('toggleBreakpoint', lineNumber)
        return true
      },
    },
  })
  const extensions = [
    minimalSetup,
    javascript(),
    oneDark,
    theme,
    breakpointGutter,
    lineNumbers(),
    highlightActiveLine(),
    highlightActiveLineGutter(),
    EditorView.lineWrapping,
    EditorView.editable.of(!props.readonly),
    search({ top: true }),
    keymap.of([
      ...searchKeymap,
      { key: 'Mod-h', run: openReplacePanel },
    ]),
    autocompletion({
      override: [scriptCompletions],
      addToOptions: [{
        position: 10,
        render: (completion) => {
          const item = completion as unknown as { iconUrl?: string; type?: string }
          if (!item.iconUrl) {
            if (item.type !== 'item') return null
            const fallback = document.createElement('span')
            fallback.className = 'cm-script-item-completion-fallback'
            fallback.textContent = '◆'
            return fallback
          }
          const image = document.createElement('img')
          image.src = item.iconUrl
          image.alt = ''
          image.className = 'cm-script-item-completion-icon'
          return image
        },
      }],
    }),
    assetDecorations,
    breakpointDecorations,
  ]
  if (props.placeholder) extensions.push(placeholder(props.placeholder))
  view = new EditorView({
    doc: props.value,
    extensions: [
      ...extensions,
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          const text = update.state.doc.toString()
          if (text !== props.value) emit('change', text)
        }
        if (update.docChanged || update.selectionSet) emitCursor(update.state)
      }),
    ],
    parent: host.value,
  })
  emitCursor(view.state)
})

watch(
  () => props.value,
  (value) => {
    if (!view || view.state.doc.toString() === value) return
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } })
  },
)

watch(
  [() => props.breakpoints, () => props.breakableLines, () => props.pausedLine, () => props.debugPaused],
  () => {
    view?.dispatch({})
  },
  { deep: true },
)

/** Retrouve la chaîne passée à `play(...)`, `stop(...)`, etc. près du curseur. */
function stringRefNearCursor(state: ScriptEditorState): ScriptStringRef | null {
  const cursor = state.selection.main.head
  const line = state.doc.lineAt(cursor)
  const pattern = /\b([A-Za-z_$][\w$]*)\s*\(\s*(["'])([^"'\n]*)\2/g
  let best: ScriptStringRef | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (const match of line.text.matchAll(pattern)) {
    const [, call, quote, value] = match
    if (!call || !quote || value === undefined || match.index === undefined) continue
    const quoteIndex = line.text.indexOf(quote, match.index)
    if (quoteIndex < 0) continue
    const from = line.from + quoteIndex + 1
    const to = from + value.length
    const distance = cursor < from ? from - cursor : cursor > to ? cursor - to : 0
    if (distance >= bestDistance) continue
    bestDistance = distance
    best = { call, value, from, to }
  }
  return best
}

function floorFromSuffix(rawFloor: string | undefined): number {
  if (!rawFloor) return 0
  return rawFloor.startsWith('m') ? -Number(rawFloor.slice(1)) : Number(rawFloor)
}

function functionRequestAtCursor(state: ScriptEditorState): ScriptFunctionTarget | null {
  const line = state.doc.lineAt(state.selection.main.head)
  const tileMatch = TILE_FUNCTION_LINE.exec(line.text)
  if (tileMatch) {
    const [, rawX, rawY, rawFloor, kind] = tileMatch
    if (!rawX || !rawY || !kind) return null
    return {
      kind: kind as 'walk' | 'interact',
      x: Number(rawX),
      y: Number(rawY),
      floor: floorFromSuffix(rawFloor),
    }
  }
  const npcMatch = NPC_FUNCTION_LINE.exec(line.text)
  if (!npcMatch) return null
  const [, rawX, rawY, rawFloor, kind] = npcMatch
  if (!rawX || !rawY || !kind) return null
  return {
    kind: kind === 'spawn' ? 'npc-spawn' : 'npc-interact',
    x: Number(rawX),
    y: Number(rawY),
    floor: floorFromSuffix(rawFloor),
  }
}

function emitCursor(state: ScriptEditorState): void {
  const head = state.selection.main.head
  const line = state.doc.lineAt(head)
  emit('cursor', {
    line: line.number,
    column: head - line.from,
    offset: head,
    lineText: line.text,
    stringRef: stringRefNearCursor(state),
  })
  emit('functionCursor', functionRequestAtCursor(state))
}

function goToLine(line: number, column = 0): void {
  if (!view) return
  const safeLine = Math.max(1, Math.min(view.state.doc.lines, Math.round(line)))
  const info = view.state.doc.line(safeLine)
  const offset = Math.max(0, Math.min(info.length, Math.round(column)))
  const anchor = info.from + offset
  view.dispatch({
    selection: { anchor },
    effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
  })
  view.focus()
}

/** Insère du code à la position du curseur, ou remplace la sélection. */
function insertText(text: string): void {
  if (!view) return
  const selection = view.state.selection.main
  const anchor = selection.from + text.length
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert: text },
    selection: { anchor },
  })
  view.focus()
}

/** Remplace une plage précise, par exemple l'identifiant d'un asset. */
function replaceRange(from: number, to: number, text: string): void {
  if (!view) return
  view.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: from + text.length },
  })
  view.focus()
}

defineExpose({ goToLine, insertText, replaceRange })

onBeforeUnmount(() => {
  view?.destroy()
  view = null
})
</script>

<template>
  <div ref="host" class="script-field" />
</template>

<style scoped>
.script-field {
  min-height: 3.7em;
  overflow: hidden;
  border: 1px solid var(--ed-border-soft);
  border-radius: 4px;
  background: var(--ed-surface-1);
}

.script-field:focus-within {
  border-color: var(--ed-accent);
}

.script-field :deep(.cm-editor) {
  min-height: 3.7em;
  background-color: var(--ed-surface-1) !important;
}

.script-field :deep(.cm-gutters) {
  background-color: var(--ed-surface-1) !important;
}

.script-field :deep(.cm-scroller) {
  overflow: visible;
}

.script-field :deep(.cm-script-asset) {
  border-radius: 3px;
  padding: 0 2px;
  text-decoration: underline dotted;
  text-underline-offset: 2px;
}

.script-field :deep(.cm-script-asset--neutral) {
  color: #a9c7ff;
}

.script-field :deep(.cm-script-asset--known) {
  background: rgb(58 90 192 / 22%);
  color: var(--ed-accent);
}

.script-field :deep(.cm-script-asset--unknown) {
  background: rgb(180 60 70 / 26%);
  color: var(--ed-danger);
  text-decoration-color: var(--ed-danger);
}

.script-field :deep(.cm-script-run-button) {
  display: inline-grid;
  width: 20px;
  height: 20px;
  margin-left: 8px;
  place-items: center;
  padding: 0;
  border: 1px solid var(--ed-border-accent);
  border-radius: 50%;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-size: calc(10px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  vertical-align: middle;
  cursor: pointer;
}

.script-field :deep(.cm-script-run-button:hover) {
  border-color: var(--ed-accent);
  background: var(--ed-border);
}

.script-field :deep(.cm-script-asset-actions) {
  display: inline-flex;
  gap: 2px;
  margin: 0 3px;
  vertical-align: middle;
}

.script-field :deep(.cm-script-asset-button) {
  display: inline-grid;
  width: 20px;
  height: 20px;
  place-items: center;
  padding: 0;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.script-field :deep(.cm-script-asset-button:hover) {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.script-field :deep(.cm-script-asset-actions--unknown .cm-script-asset-button) {
  border-color: #7a3038;
  color: var(--ed-danger);
}

.script-field :deep(.cm-script-item-button) {
  display: inline-grid;
  width: 20px;
  height: 20px;
  margin-left: 3px;
  place-items: center;
  padding: 0;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-accent);
  font-size: calc(10px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  vertical-align: middle;
  cursor: pointer;
}

.script-field :deep(.cm-script-item-button:hover) {
  border-color: var(--ed-accent);
}

.script-field :deep(.cm-script-item-button img) {
  width: 16px;
  height: 16px;
  object-fit: contain;
  image-rendering: pixelated;
}

.script-field :deep(.cm-script-item-button--unknown) {
  border-color: #7a3038;
  color: var(--ed-danger);
}

.script-field :deep(.cm-script-item-completion-icon) {
  width: 18px;
  height: 18px;
  object-fit: contain;
  image-rendering: pixelated;
  vertical-align: middle;
}

.script-field :deep(.cm-completionIcon-item) {
  display: none;
}

.script-field :deep(.cm-script-item-completion-fallback) {
  color: var(--ed-accent);
}

@media (max-width: 640px) {
  .script-field :deep(.cm-script-asset-button),
  .script-field :deep(.cm-script-run-button) {
    width: 28px;
    height: 28px;
    font-size: calc(13px * var(--editor-text-scale, 1));
  }
}
</style>
