/** Target objects that can declare game-specific custom data fields. */
export const CUSTOM_VAR_TARGETS = [
  'item',
  'character',
  'mob',
  'map',
  'tile',
  'image',
  'sound',
] as const
export type CustomVarTarget = (typeof CUSTOM_VAR_TARGETS)[number]

/** Types supported by the editor schema. Runtime values stay plain JSON. */
export const CUSTOM_VAR_TYPES = [
  'boolean',
  'number',
  'string',
  'item',
  'character',
  'choice',
] as const
export type CustomVarType = (typeof CUSTOM_VAR_TYPES)[number]

export interface CustomVarDefinition {
  name: string
  type: CustomVarType
  /** Value is an array when true. */
  multiple?: boolean
  /** Allowed values for `choice`. */
  choices?: string[]
  mandatory?: boolean
  condition?: string
}

export type CustomVars = Partial<Record<CustomVarTarget, CustomVarDefinition[]>>
export type CustomTagLists = Partial<Record<CustomVarTarget, string[]>>

export const DEFAULT_CUSTOM_TAGS: Record<CustomVarTarget, string[]> = {
  item: ['fishable', 'cookable', 'edible', 'quest'],
  character: [],
  mob: [],
  map: [],
  tile: ['fishable', 'harvestable', 'hazard'],
  image: ['indoor', 'outdoor'],
  sound: [],
}

export const DEFAULT_CATEGORY_CHOICES: Record<CustomVarTarget, string[]> = {
  item: ['consumable', 'equipment', 'other'],
  character: [],
  mob: ['enemy', 'boss', 'person'],
  map: [],
  tile: [],
  image: [],
  sound: [],
}

export function defaultCustomVarsFor(target: CustomVarTarget): CustomVarDefinition[] {
  return [
    {
      name: 'category',
      type: 'choice',
      choices: [...DEFAULT_CATEGORY_CHOICES[target]],
    },
    {
      name: 'tags',
      type: 'choice',
      multiple: true,
      choices: [...DEFAULT_CUSTOM_TAGS[target]],
    },
  ]
}

export interface CustomVarOption {
  id: string
  name: string
}

export const CUSTOM_VAR_TARGET_LABELS: Record<CustomVarTarget, string> = {
  item: 'Items',
  character: 'Characters',
  mob: 'Mobs',
  map: 'Maps',
  tile: 'Tiles',
  image: 'Images',
  sound: 'Sounds',
}

export const CUSTOM_VAR_TYPE_LABELS: Record<CustomVarType, string> = {
  boolean: 'Boolean',
  number: 'Number',
  string: 'String',
  item: 'Item',
  character: 'Character',
  choice: 'Choice',
}

export const CUSTOM_VAR_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/

/** Removes empty declarations and keeps the canonical target/type order. */
export function cleanCustomVars(value: CustomVars | null | undefined): CustomVars {
  const result: CustomVars = {}
  if (!value) return result
  for (const target of CUSTOM_VAR_TARGETS) {
    const entries = value[target]
    if (!entries) continue
    result[target] = entries.map((entry) => ({
      name: entry.name,
      type: entry.type,
      ...(entry.multiple ? { multiple: true } : {}),
      ...(entry.type === 'choice' && entry.choices?.length
        ? { choices: entry.choices }
        : {}),
      ...(entry.mandatory ? { mandatory: true } : {}),
      ...(entry.condition ? { condition: entry.condition } : {}),
    }))
  }
  return result
}
