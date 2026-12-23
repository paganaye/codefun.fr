<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AdaptiveSections from '@/components/AdaptiveSections.vue'
import type {
  ScriptInsertFunction,
  ScriptInsertVariable,
} from '@/components/scriptEditor'
import { vPopupAnchor } from '@/composables/popupAnchor'

const props = defineProps<{
  assetInsert?: boolean
  variables?: ScriptInsertVariable[]
  functions?: ScriptInsertFunction[]
  /** Which menu(s) to render. */
  menu?: 'commands' | 'variables' | 'functions' | 'both'
  /** When set, the menu is rendered as a docked side panel instead of dropdowns. */
  dock?: 'left' | 'right'
  /** Adds a dock/undock action inside the dropdown menu. */
  dockable?: boolean
  commandsDocked?: boolean
  variablesDocked?: boolean
  /** Largeur du panneau docké, en pixels. */
  width?: number
  /** Render only the panel body, for a tabbed dock container. */
  embedded?: boolean
  /** Render the dropdown trigger as an icon instead of text. */
  triggerIcon?: string[]
}>()

const emit = defineEmits<{
  insert: [code: string]
  insertAsset: []
  toggleDock: [menu: 'commands' | 'variables']
  undock: []
}>()

interface MenuOption {
  key: string
  label: string
  value?: string
  action?: 'asset'
  description?: string
  currentValue?: string
}

interface MenuGroup {
  label: string
  items: MenuOption[]
}

const INSERTS = [
  {
    label: 'Message',
    code: 'message("")',
    description: 'Shows a message and waits for the player to click.\nExample: message("Hello!")',
  },
  {
    label: 'Say',
    code: 'say("")',
    description: 'Shows a speech bubble above the player.\nExample: say("Hi!")',
  },
  {
    label: 'Think',
    code: 'think("")',
    description: 'Shows a thought bubble above the player.\nExample: think("I wonder...")',
  },
  {
    label: 'Notice',
    code: 'notice("")',
    description: 'Shows a short action notice under the player.\nExample: notice("You found a key.")',
  },
  {
    label: 'Input',
    code: 'input("")',
    description: 'Asks the player for a text answer.\nReturns the text typed by the player.',
  },
  {
    label: 'Give',
    code: 'give("", 1)',
    description: 'Gives an item to the player.\nFirst argument: item id.',
  },
  {
    label: 'Teleport',
    code: 'teleport(0, 0)',
    description: 'Teleports the player to a tile.\nExample: teleport(12, 5)',
  },
  {
    label: 'Wait',
    code: 'wait(1)',
    description: 'Pauses the script for the given number of seconds.\nExample: wait(1)',
  },
  {
    label: 'Stop',
    code: 'stop("")',
    description: 'Stops a sound or effect.\nExample: stop("door_open")',
  },
] as const

const TILE_TRIGGER = /^on_tile_(\d+)_(\d+)(?:_(m?\d+))?_(walk|interact)$/
const NPC_TRIGGER = /^on_pnj_(\d+)_(\d+)(?:_(m?\d+))?_(spawn|interact)$/

function floorLabel(raw: string | undefined): string {
  if (!raw) return 'floor 0'
  const floor = raw.startsWith('m') ? -Number(raw.slice(1)) : Number(raw)
  return `floor ${floor}`
}

function describeFunction(fn: ScriptInsertFunction): string {
  const tile = TILE_TRIGGER.exec(fn.name)
  if (tile) {
    const [, x, y, rawFloor, kind] = tile
    const timing = kind === 'walk'
      ? 'when the player walks onto this tile'
      : 'when the player interacts with this tile'
    return `Tile trigger (${kind})\nRuns ${timing}.\nPosition: (${x}, ${y}), ${floorLabel(rawFloor)}.\nParameter: tile (this tile).`
  }
  const npc = NPC_TRIGGER.exec(fn.name)
  if (npc) {
    const [, x, y, rawFloor, kind] = npc
    const timing = kind === 'spawn'
      ? 'when the character spawns'
      : 'when the player interacts with this character'
    return `NPC trigger (${kind})\nRuns ${timing}.\nPosition: (${x}, ${y}), ${floorLabel(rawFloor)}.\nParameter: pnj (this character).`
  }
  const signature = `${fn.name}(${fn.params.join(', ')})`
  return fn.source === 'map'
    ? `Map function\nCall it from another script:\n${signature}`
    : `Global game function\nAvailable on every map.\nExample: ${signature}`
}

const menusRef = ref<HTMLElement | null>(null)
const openMenu = ref<'commands' | 'variables' | 'functions' | null>(null)
const tooltip = ref<{ description: string; left: number; top: number } | null>(null)

const commandGroups = computed<MenuGroup[]>(() => {
  const groups: MenuGroup[] = [{
    label: 'Actions',
    items: INSERTS.map((action) => ({
      key: action.label,
      label: action.label,
      value: action.code,
      description: action.description,
    })),
  }]

  const functions = (props.functions ?? [])
    .filter((fn) => !INSERTS.some((action) => action.label === fn.name))
    .map((fn) => {
      const signature = `${fn.name}(${fn.params.join(', ')})`
      return {
        key: `${fn.source}:${fn.name}`,
        label: fn.name,
        value: signature,
        description: describeFunction(fn),
      }
    })
  if (functions.length) groups.push({ label: 'Functions', items: functions })

  if (props.assetInsert) {
    groups.push({
      label: 'Assets',
      items: [{
        key: 'asset',
        label: 'Play an asset…',
        action: 'asset',
        description: 'Choose a sound or effect asset to play.\nThe asset id is inserted into play(...).',
      }],
    })
  }
  return groups
})

const functionGroups = computed<MenuGroup[]>(() => {
  const functions = (props.functions ?? [])
    .filter((fn) => !INSERTS.some((action) => action.label === fn.name))
    .map((fn) => {
      const signature = `${fn.name}(${fn.params.join(', ')})`
      return {
        key: `${fn.source}:${fn.name}`,
        label: fn.name,
        value: signature,
        description: describeFunction(fn),
      }
    })
  return functions.length ? [{ label: 'Functions', items: functions }] : []
})

const variableGroups = computed<MenuGroup[]>(() => {
  const groups = new Map<string, MenuOption[]>()
  for (const variable of props.variables ?? []) {
    const entries = groups.get(variable.group) ?? []
    entries.push({
      key: `${variable.group}:${variable.value}`,
      label: variable.label,
      value: variable.value,
      description: variable.description,
      currentValue: variable.currentValue,
    })
    groups.set(variable.group, entries)
  }
  return [...groups.entries()].map(([label, items]) => ({ label, items }))
})

const variableSections = computed(() =>
  variableGroups.value.map((group) => ({
    id: group.label,
    label: group.label,
    count: group.items.length,
    items: group.items,
  })),
)

const showCommands = computed(() =>
  props.menu === undefined || props.menu === 'commands' || props.menu === 'both',
)
const showVariables = computed(() =>
  props.menu === undefined || props.menu === 'variables' || props.menu === 'both',
)
const showFunctions = computed(() => props.menu === 'functions')
const dockTitle = computed(() =>
  props.menu === 'commands'
    ? 'Commands'
    : props.menu === 'variables'
      ? 'Variables'
      : props.menu === 'functions'
        ? 'Functions'
        : 'Insert',
)

function toggleMenu(menu: 'commands' | 'variables' | 'functions'): void {
  openMenu.value = openMenu.value === menu ? null : menu
  hideTooltip()
}

function closeMenus(): void {
  openMenu.value = null
  hideTooltip()
}

function chooseOption(option: MenuOption): void {
  closeMenus()
  if (option.action === 'asset') emit('insertAsset')
  else if (option.value) emit('insert', option.value)
}

function toggleDock(menu: 'commands' | 'variables'): void {
  closeMenus()
  emit('toggleDock', menu)
}

function showTooltip(option: MenuOption, event: Event): void {
  if (!option.description || typeof window === 'undefined') {
    tooltip.value = null
    return
  }
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const maxWidth = 280
  const preferredLeft = rect.right + 8
  const left = preferredLeft + maxWidth > window.innerWidth
    ? Math.max(8, rect.left - maxWidth - 8)
    : preferredLeft
  tooltip.value = {
    description: option.description,
    left,
    top: Math.max(8, Math.min(rect.top, window.innerHeight - 72)),
  }
}

function hideTooltip(): void {
  tooltip.value = null
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!(event.target instanceof Node)) return
  if (menusRef.value?.contains(event.target)) return
  closeMenus()
}

onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocumentPointerDown))
</script>

<template>
  <component
    :is="embedded ? 'div' : 'aside'"
    v-if="embedded || dock"
    class="script-insert-dock"
    :class="[
      dock ? `script-insert-dock--${dock}` : '',
      { 'script-insert-dock--embedded': embedded },
    ]"
    :style="embedded ? undefined : { flexBasis: `${width ?? 220}px` }"
  >
    <header v-if="!embedded" class="script-insert-dock-head">
      <strong>{{ dockTitle }}</strong>
      <button
        type="button"
        class="script-insert-dock-button"
        title="Undock"
        aria-label="Undock"
        @click="emit('undock')"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M14 4h6v6" />
          <path d="M20 4l-8 8" />
          <path d="M10 6H5a1 1 0 00-1 1v12a1 1 0 001 1h12a1 1 0 001-1v-5" />
        </svg>
      </button>
    </header>
    <div class="script-insert-dock-body">
      <section v-if="showCommands" class="script-insert-dock-section">
        <div v-if="showCommands && showVariables" class="script-insert-dock-title">Commands</div>
        <template v-for="group in commandGroups" :key="group.label">
          <div class="script-menu-group-label">{{ group.label }}</div>
          <button
            v-for="option in group.items"
            :key="option.key"
            type="button"
            class="script-menu-option"
            :title="option.description"
            @click="chooseOption(option)"
          >
            {{ option.label }}
          </button>
        </template>
      </section>
      <section v-if="showVariables && variables !== undefined" class="script-insert-dock-section">
        <div v-if="showCommands && showVariables" class="script-insert-dock-title">Variables</div>
        <AdaptiveSections
          class="script-insert-variable-sections"
          :sections="variableSections"
          :breakpoint="420"
          aria-label="Variables"
        >
          <template #content="{ section }">
            <button
              v-for="option in section.items"
              :key="option.key"
              type="button"
              class="script-menu-option script-menu-option--variable"
              :title="option.description"
              @click="chooseOption(option)"
            >
              <span class="script-menu-option-label">{{ option.label }}</span>
              <span
                v-if="option.currentValue !== undefined"
                class="script-menu-option-current"
              >
                {{ option.currentValue }}
              </span>
            </button>
          </template>
        </AdaptiveSections>
      </section>
      <section v-if="showFunctions" class="script-insert-dock-section">
        <template v-for="group in functionGroups" :key="group.label">
          <div class="script-menu-group-label">{{ group.label }}</div>
          <button
            v-for="option in group.items"
            :key="option.key"
            type="button"
            class="script-menu-option"
            :title="option.description"
            @click="chooseOption(option)"
          >
            {{ option.label }}
          </button>
        </template>
        <p v-if="!functionGroups.length" class="script-menu-empty">No functions in this script.</p>
      </section>
    </div>
  </component>
  <div
    v-else
    ref="menusRef"
    class="script-insert-menus"
    @keydown.esc.stop="closeMenus"
  >
    <div v-if="showCommands" class="script-menu">
      <button
        type="button"
        class="script-insert-select script-menu-trigger"
        :class="{ 'script-menu-trigger--icon': triggerIcon?.length }"
        aria-haspopup="menu"
        :aria-label="triggerIcon?.length ? 'Commands' : undefined"
        :title="triggerIcon?.length ? 'Commands' : undefined"
        :aria-expanded="openMenu === 'commands'"
        @click="toggleMenu('commands')"
      >
        <svg
          v-if="triggerIcon?.length"
          class="script-menu-trigger-icon"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path v-for="(d, index) in triggerIcon" :key="index" :d="d" />
        </svg>
        <span v-if="triggerIcon?.length" class="script-menu-trigger-label">Commands</span>
        <template v-else>
          <span>Commands</span>
          <span class="script-menu-caret" aria-hidden="true">▾</span>
        </template>
      </button>
      <div
        v-if="openMenu === 'commands'"
        class="script-menu-popover" v-popup-anchor
        role="menu"
        aria-label="Commands"
        @scroll="hideTooltip"
      >
        <button
          v-if="dockable"
          type="button"
          class="script-menu-dock"
          @click="toggleDock('commands')"
        >
          {{ commandsDocked ? 'Undock' : 'Dock' }}
        </button>
        <div
          v-for="group in commandGroups"
          :key="group.label"
          class="script-menu-group"
        >
          <div class="script-menu-group-label">{{ group.label }}</div>
          <button
            v-for="option in group.items"
            :key="option.key"
            type="button"
            class="script-menu-option"
            role="menuitem"
            @click="chooseOption(option)"
            @mouseenter="showTooltip(option, $event)"
            @mouseleave="hideTooltip"
            @focus="showTooltip(option, $event)"
            @blur="hideTooltip"
          >
            {{ option.label }}
          </button>
        </div>
      </div>
    </div>

    <div v-if="showVariables && variables !== undefined" class="script-menu">
      <button
        type="button"
        class="script-insert-select script-menu-trigger"
        :class="{ 'script-menu-trigger--icon': triggerIcon?.length }"
        aria-haspopup="menu"
        :aria-label="triggerIcon?.length ? 'Variables' : undefined"
        :title="triggerIcon?.length ? 'Variables' : undefined"
        :aria-expanded="openMenu === 'variables'"
        @click="toggleMenu('variables')"
      >
        <svg
          v-if="triggerIcon?.length"
          class="script-menu-trigger-icon"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path v-for="(d, index) in triggerIcon" :key="index" :d="d" />
        </svg>
        <span v-if="triggerIcon?.length" class="script-menu-trigger-label">Variables</span>
        <template v-else>
          <span>Variables</span>
          <span class="script-menu-caret" aria-hidden="true">▾</span>
        </template>
      </button>
      <div
        v-if="openMenu === 'variables'"
        class="script-menu-popover" v-popup-anchor
        role="menu"
        aria-label="Variables"
        @scroll="hideTooltip"
      >
        <button
          v-if="dockable"
          type="button"
          class="script-menu-dock"
          @click="toggleDock('variables')"
        >
          {{ variablesDocked ? 'Undock' : 'Dock' }}
        </button>
        <div
          v-for="group in variableGroups"
          :key="group.label"
          class="script-menu-group"
        >
          <div class="script-menu-group-label">{{ group.label }}</div>
          <button
            v-for="option in group.items"
            :key="option.key"
            type="button"
            class="script-menu-option script-menu-option--variable"
            role="menuitem"
            @click="chooseOption(option)"
            @mouseenter="showTooltip(option, $event)"
            @mouseleave="hideTooltip"
            @focus="showTooltip(option, $event)"
            @blur="hideTooltip"
          >
            <span class="script-menu-option-label">{{ option.label }}</span>
            <span
              v-if="option.currentValue !== undefined"
              class="script-menu-option-current"
            >
              {{ option.currentValue }}
            </span>
          </button>
        </div>
      </div>
    </div>

    <div v-if="showFunctions" class="script-menu">
      <button
        type="button"
        class="script-insert-select script-menu-trigger"
        :class="{ 'script-menu-trigger--icon': triggerIcon?.length }"
        aria-haspopup="menu"
        :aria-label="triggerIcon?.length ? 'Functions' : undefined"
        :title="triggerIcon?.length ? 'Functions' : undefined"
        :aria-expanded="openMenu === 'functions'"
        @click="toggleMenu('functions')"
      >
        <svg
          v-if="triggerIcon?.length"
          class="script-menu-trigger-icon"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path v-for="(d, index) in triggerIcon" :key="index" :d="d" />
        </svg>
        <span v-if="triggerIcon?.length" class="script-menu-trigger-label">Functions</span>
        <template v-else>
          <span>Functions</span>
          <span class="script-menu-caret" aria-hidden="true">▾</span>
        </template>
      </button>
      <div
        v-if="openMenu === 'functions'"
        class="script-menu-popover" v-popup-anchor
        role="menu"
        aria-label="Functions"
        @scroll="hideTooltip"
      >
        <div
          v-for="group in functionGroups"
          :key="group.label"
          class="script-menu-group"
        >
          <div class="script-menu-group-label">{{ group.label }}</div>
          <button
            v-for="option in group.items"
            :key="option.key"
            type="button"
            class="script-menu-option"
            role="menuitem"
            @click="chooseOption(option)"
            @mouseenter="showTooltip(option, $event)"
            @mouseleave="hideTooltip"
            @focus="showTooltip(option, $event)"
            @blur="hideTooltip"
          >
            {{ option.label }}
          </button>
        </div>
        <p v-if="!functionGroups.length" class="script-menu-empty">No functions in this script.</p>
      </div>
    </div>

    <Teleport to="body">
      <div
        v-if="tooltip"
        class="script-menu-tooltip"
        role="tooltip"
        :style="{ left: `${tooltip.left}px`, top: `${tooltip.top}px` }"
      >
        {{ tooltip.description }}
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.script-insert-menus {
  display: flex;
  align-items: center;
  gap: 10px;
}

.script-insert-dock {
  display: flex;
  flex: 0 0 220px;
  min-width: 0;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-1);
}

.script-insert-dock-head {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  height: 28px;
  padding: 0 5px 0 8px;
  border-bottom: 1px solid var(--ed-border);
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.script-insert-dock-head strong {
  color: var(--ed-accent);
  font-weight: 400;
}

.script-insert-dock-button {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text-muted);
  font-size: calc(14px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.script-insert-dock-button svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.script-insert-dock-button:hover,
.script-insert-dock-button:focus-visible {
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  outline: none;
}

.script-insert-dock-body {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  padding: 6px;
}

.script-insert-dock-section {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.script-insert-dock-section + .script-insert-dock-section {
  padding-top: 8px;
  border-top: 1px solid var(--ed-border);
}

.script-insert-dock-title {
  padding: 2px 4px;
  color: var(--ed-accent);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.script-menu {
  position: relative;
}

.script-insert-select {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 7px;
  min-height: 24px;
  max-width: 240px;
  padding: 0 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-transform: none;
  letter-spacing: 0;
  white-space: nowrap;
  cursor: pointer;
}

.script-insert-select:hover,
.script-insert-select:focus-visible,
.script-insert-select[aria-expanded='true'] {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  outline: none;
}

.script-menu-caret {
  font-size: calc(9px * var(--editor-text-scale, 1));
  opacity: 0.7;
}

.script-menu-trigger--icon {
  width: auto;
  min-width: 52px;
  max-width: none;
  flex: 0 0 auto;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  min-height: 50px;
  padding: 4px 6px;
  border-color: transparent;
  background: transparent;
  color: var(--ed-text);
  font-size: calc(10px * var(--editor-text-scale, 1)); line-height: 1.1; font-family: system-ui, sans-serif;
}

.script-menu-trigger--icon:hover,
.script-menu-trigger--icon:focus-visible,
.script-menu-trigger--icon[aria-expanded='true'] {
  border-color: var(--ed-border-accent);
  background: var(--ed-button-bg);
  color: var(--ed-text);
}

.script-menu-trigger-icon {
  width: 22px;
  height: 22px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.script-menu-trigger-label {
  line-height: 1.1;
}

.script-menu-popover {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 60;
  min-width: 180px;
  max-width: 260px;
  max-height: 320px;
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-3);
  box-shadow: 0 8px 20px rgb(0 0 0 / 45%);
}

.script-menu-group + .script-menu-group {
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px solid var(--ed-border);
}

.script-menu-group-label {
  padding: 3px 7px 2px;
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.script-menu-option {
  display: block;
  width: 100%;
  overflow: hidden;
  padding: 4px 7px;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.script-menu-option:hover,
.script-menu-option:focus-visible {
  background: var(--ed-border);
  color: var(--ed-accent);
  outline: none;
}

.script-menu-option--variable {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.script-menu-option-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.script-menu-option-current {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.script-menu-dock {
  display: block;
  width: 100%;
  margin: 0 0 4px;
  padding: 4px 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-align: left;
  cursor: pointer;
}

.script-menu-dock:hover,
.script-menu-dock:focus-visible {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  outline: none;
}

.script-menu-tooltip {
  position: fixed;
  z-index: 1000;
  width: max-content;
  max-width: 280px;
  padding: 6px 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); line-height: 1.4; font-family: system-ui, sans-serif;
  white-space: pre-line;
  box-shadow: 0 6px 18px rgb(0 0 0 / 50%);
  pointer-events: none;
}
.script-menu-empty {
  margin: 6px 0;
  padding: 4px 7px;
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}
</style>
