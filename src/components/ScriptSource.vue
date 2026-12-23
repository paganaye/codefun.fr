<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ScriptField from '@/components/ScriptField.vue'
import ScriptInsertMenu from '@/components/ScriptInsertMenu.vue'
import ScriptOpenMenu from '@/components/ScriptOpenMenu.vue'
import { astPathAtOffset, parseJs, parsePython, type AstPathNode } from '@/lang/parse'
import { printJs, printPython } from '@/lang/print'
import type { FileNode, Statement } from '@/lang/ast'
import type {
  ScriptAssetAction,
  ScriptAssetReplace,
  ScriptCompletionAsset,
  ScriptCursorInfo,
  ScriptFunctionTarget,
  ScriptInsertFunction,
  ScriptInsertVariable,
  ScriptOpenOption,
  ScriptStringRef,
  ScriptTestRequest,
} from '@/components/scriptEditor'
import { DEBUG } from '@/AppConsts'

const props = defineProps<{
  value: string
  placeholder?: string
  readonly?: boolean
  assets?: ScriptCompletionAsset[]
  assetInsert?: boolean
  variables?: ScriptInsertVariable[]
  functions?: ScriptInsertFunction[]
  /** Scripts proposés dans le menu Open, à gauche de Commands. */
  openOptions?: ScriptOpenOption[]
  /** Masque la barre interne quand l'appelant fournit sa propre barre commune. */
  hideHead?: boolean
  breakpoints?: number[]
  breakableLines?: number[]
  pausedLine?: number | null
  debugPaused?: boolean
}>()

const emit = defineEmits<{
  change: [value: string]
  cursor: [context: ScriptCursorInfo]
  assetAction: [action: ScriptAssetAction, ref: ScriptStringRef, replace: ScriptAssetReplace]
  itemAction: [ref: ScriptStringRef, replace: ScriptAssetReplace]
  runFunction: [request: ScriptTestRequest]
  functionCursor: [request: ScriptFunctionTarget | null]
  insertAsset: []
  open: [id: string]
  toggleBreakpoint: [line: number]
}>()

type Language = 'js' | 'python'

const sourceField = ref<InstanceType<typeof ScriptField> | null>(null)
const language = ref<Language>('js')
const draft = ref(props.value)
const error = ref('')
const cursor = ref<ScriptCursorInfo | null>(null)
let lastEmitted = props.value

function onCursor(info: ScriptCursorInfo): void {
  cursor.value = info
  emit('cursor', info)
}

function describeAstNode(node: AstPathNode): string {
  switch (node.kind) {
    case 'File': return `File (${node.statements.length} statements)`
    case 'FunctionDeclaration': return `FunctionDeclaration ${node.name}(${node.params.join(', ')})`
    case 'BlockStatement': return `BlockStatement (${node.statements.length} statements)`
    case 'ExpressionStatement': return 'ExpressionStatement'
    case 'CallExpression': return 'CallExpression'
    case 'Identifier': return `Identifier ${node.name}`
    case 'StringLiteral': return `StringLiteral ${JSON.stringify(node.value)}`
    case 'NumberLiteral': return `NumberLiteral ${node.value}`
    case 'BooleanLiteral': return `BooleanLiteral ${node.value}`
    case 'NullLiteral': return 'NullLiteral'
    case 'MemberExpression': return `MemberExpression .${node.property}`
    case 'IndexExpression': return 'IndexExpression'
    case 'ArrayLiteral': return `ArrayLiteral (${node.items.length})`
    case 'ObjectLiteral': return `ObjectLiteral (${node.properties.length})`
    case 'BinaryExpression': return `BinaryExpression ${node.operator}`
    case 'UnaryExpression': return `UnaryExpression ${node.operator}`
    case 'ConditionalExpression': return 'ConditionalExpression'
    case 'VariableDeclaration': return `VariableDeclaration ${node.declaration} ${node.name}`
    case 'AssignmentStatement': return `AssignmentStatement ${node.name}`
    case 'MemberAssignmentStatement': return `MemberAssignmentStatement ${node.path.join('.')}`
    case 'IfStatement': return 'IfStatement'
    case 'WhileStatement': return 'WhileStatement'
    case 'ForOfStatement': return `ForOfStatement ${node.variable}`
    case 'SwitchStatement': return 'SwitchStatement'
    case 'ReturnStatement': return 'ReturnStatement'
    case 'BreakStatement': return 'BreakStatement'
    case 'ContinueStatement': return 'ContinueStatement'
    case 'BlockComment': return 'BlockComment'
    case 'DirectiveComment': return 'DirectiveComment'
    case 'BlankLine': return 'BlankLine'
    case 'InvalidStatement': return `InvalidStatement ${JSON.stringify(node.text)}`
    default: return node.kind
  }
}

const TILE_FUNCTION_NAME = /^on_tile_(\d+)_(\d+)(?:_(m?\d+))?_(walk|interact)$/
const NPC_FUNCTION_NAME = /^on_pnj_(\d+)_(\d+)(?:_(m?\d+))?_(spawn|interact)$/

function floorFromSuffix(rawFloor: string | undefined): number {
  if (!rawFloor) return 0
  return rawFloor.startsWith('m') ? -Number(rawFloor.slice(1)) : Number(rawFloor)
}

function functionTargetFromPath(path: AstPathNode[]): ScriptFunctionTarget | null {
  for (let index = path.length - 1; index >= 0; index--) {
    const node = path[index]!
    if (node.kind !== 'FunctionDeclaration') continue
    const tileMatch = TILE_FUNCTION_NAME.exec(node.name)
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
    const npcMatch = NPC_FUNCTION_NAME.exec(node.name)
    if (!npcMatch) continue
    const [, rawX, rawY, rawFloor, kind] = npcMatch
    if (!rawX || !rawY || !kind) return null
    return {
      kind: kind === 'spawn' ? 'npc-spawn' : 'npc-interact',
      x: Number(rawX),
      y: Number(rawY),
      floor: floorFromSuffix(rawFloor),
    }
  }
  return null
}

const astFile = computed(() => {
  try {
    return language.value === 'js' ? parseJs(draft.value) : parsePython(draft.value)
  } catch {
    return null
  }
})

const astPath = computed(() => {
  const info = cursor.value
  if (!info || !astFile.value) return []
  return astPathAtOffset(astFile.value, info.offset)
})

const functionCursor = computed(() => functionTargetFromPath(astPath.value))
watch(functionCursor, (request) => emit('functionCursor', request))

const astDebug = computed(() => {
  if (!DEBUG.AST) return ''
  const info = cursor.value
  if (!info) return ''
  try {
    const path = astPath.value
    if (!path.length && !astFile.value) return 'AST error: parse failed'
    const lines = [`cursor ${info.line}:${info.column} (offset ${info.offset})`]
    for (let index = 0; index < path.length; index++) {
      const node = path[index]!
      const start = node.span?.start ?? -1
      const end = node.span?.end ?? -1
      const snippet = node.span
        ? draft.value.slice(node.span.start, node.span.end).replace(/\s+/g, ' ').slice(0, 80)
        : ''
      lines.push(`${'  '.repeat(index)}${describeAstNode(node)} [${start}, ${end}] ${snippet}`)
    }
    return lines.join('\n')
  } catch (reason) {
    return `AST error: ${reason instanceof Error ? reason.message : String(reason)}`
  }
})

function hasInvalidStatement(statement: Statement): boolean {
  if (statement.kind === 'InvalidStatement') return true
  if (statement.kind === 'BlockStatement') return statement.statements.some(hasInvalidStatement)
  if (statement.kind === 'FunctionDeclaration') {
    return statement.body.statements.some(hasInvalidStatement)
  }
  if (statement.kind === 'ForOfStatement') {
    return statement.body.statements.some(hasInvalidStatement)
  }
  if (statement.kind === 'SwitchStatement') {
    return statement.cases.some((item) => item.body.statements.some(hasInvalidStatement))
  }
  if (statement.kind === 'ReturnStatement') {
    return statement.value ? hasInvalidStatement({ kind: 'ExpressionStatement', expression: statement.value }) : false
  }
  if (statement.kind === 'IfStatement') {
    return (
      hasInvalidStatement(statement.consequent) ||
      (statement.alternate ? hasInvalidStatement(statement.alternate) : false)
    )
  }
  if (statement.kind === 'WhileStatement') return hasInvalidStatement(statement.body)
  return false
}

function hasInvalid(file: FileNode): boolean {
  return file.statements.some(hasInvalidStatement)
}

function toPython(source: string): string | null {
  const file = parseJs(source)
  if (hasInvalid(file)) {
    error.value = 'The JS source contains an invalid line.'
    return null
  }
  error.value = ''
  return printPython(file)
}

function toJs(source: string): string | null {
  const file = parsePython(source)
  if (hasInvalid(file)) {
    error.value = 'The Python source contains an invalid line.'
    return null
  }
  error.value = ''
  return printJs(file)
}

function selectLanguage(next: Language): void {
  if (next === language.value) return
  if (next === 'python') {
    const converted = toPython(props.value)
    if (converted === null) return
    language.value = 'python'
    draft.value = converted
    return
  }
  const converted = toJs(draft.value)
  if (converted === null) return
  language.value = 'js'
  draft.value = converted
  lastEmitted = converted
  emit('change', converted)
}

function onLanguageChange(event: Event): void {
  const select = event.target as HTMLSelectElement
  selectLanguage(select.value as Language)
  // Si la conversion échoue, le select revient sur la langue réellement active.
  select.value = language.value
}

function onChange(value: string): void {
  draft.value = value
  if (language.value === 'js') {
    lastEmitted = value
    error.value = ''
    emit('change', value)
    return
  }
  const converted = toJs(value)
  if (converted === null) return
  lastEmitted = converted
  emit('change', converted)
}

function goToLine(line: number, column = 0): void {
  sourceField.value?.goToLine(line, column)
}

function insertText(text: string): void {
  sourceField.value?.insertText(text)
}

function replaceRange(from: number, to: number, text: string): void {
  sourceField.value?.replaceRange(from, to, text)
}

function onAssetAction(action: ScriptAssetAction, ref: ScriptStringRef): void {
  emit('assetAction', action, ref, (id: string) => replaceRange(ref.from, ref.to, id))
}

function onItemAction(ref: ScriptStringRef): void {
  emit('itemAction', ref, (id: string) => replaceRange(ref.from, ref.to, id))
}

function setLanguage(next: Language): void {
  selectLanguage(next)
}

function getLanguage(): Language {
  return language.value
}

defineExpose({ goToLine, insertText, replaceRange, setLanguage, getLanguage })

watch(
  () => props.value,
  (value) => {
    if (language.value === 'js') {
      draft.value = value
    } else if (value !== lastEmitted) {
      // Une modification venue du parent ne peut pas être affichée en Python
      // sans perdre l'état en cours : on repasse en JS.
      language.value = 'js'
      draft.value = value
    }
  },
)
</script>

<template>
  <div class="script-source">
    <div v-if="!hideHead" class="script-source-head">
      <span>Source</span>
      <ScriptOpenMenu
        v-if="openOptions?.length"
        :options="openOptions"
        @open="emit('open', $event)"
      />
      <span v-if="readonly" class="script-readonly-badge">Read only</span>
      <ScriptInsertMenu
        v-if="!readonly"
        :asset-insert="assetInsert"
        :variables="variables"
        :functions="functions"
        @insert="insertText"
        @insert-asset="emit('insertAsset')"
      />
      <select
        v-if="!readonly"
        class="script-language-select"
        aria-label="Script syntax"
        :value="language"
        @change="onLanguageChange"
      >
        <option value="js">JS</option>
        <option value="python">Python</option>
      </select>
    </div>
    <ScriptField
      ref="sourceField"
      :value="draft"
      :placeholder="placeholder"
      :readonly="readonly"
      :assets="assets"
      :breakpoints="breakpoints"
      :breakable-lines="breakableLines"
      :paused-line="pausedLine"
      :debug-paused="debugPaused"
      @change="onChange"
      @cursor="onCursor"
      @asset-action="onAssetAction"
      @item-action="onItemAction"
      @run-function="emit('runFunction', $event)"
      @toggle-breakpoint="emit('toggleBreakpoint', $event)"
    />
    <p v-if="error" class="script-source-error">{{ error }}</p>
    <div v-if="astDebug" class="script-ast-debug">
      <span>AST debug</span>
      <pre>{{ astDebug }}</pre>
    </div>
  </div>
</template>

<style scoped>
.script-source {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.script-source-head {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 10px;
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.script-readonly-badge {
  padding: 2px 6px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  letter-spacing: 0;
  text-transform: none;
}

.script-insert-select {
  min-height: 24px;
  max-width: 120px;
  padding: 0 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.script-insert-select:hover,
.script-insert-select:focus {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  outline: none;
}

.script-language-select {
  min-height: 24px;
  margin-left: auto;
  padding: 0 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-transform: none;
  cursor: pointer;
}

.script-language-select:hover,
.script-language-select:focus {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  outline: none;
}

.script-source-error {
  margin: 0;
  color: var(--ed-danger);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.script-ast-debug {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 5px 7px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 4px;
  background: var(--ed-surface-0);
  color: var(--ed-link);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.script-ast-debug > span {
  color: var(--ed-text-faint);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.script-ast-debug pre {
  margin: 0;
  overflow: auto;
  white-space: pre;
  font-size: calc(10px * var(--editor-text-scale, 1)); line-height: 1.45; font-family: ui-monospace, SFMono-Regular, monospace;
}
</style>
