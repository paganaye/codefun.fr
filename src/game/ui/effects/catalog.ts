import type { CustomVarDefinition } from '@/game/customVars'
import type { EffectParamDefinition } from './types'
import { dustEffect } from './dust'
import { explosionEffect } from './explosion'
import { flashEffect } from './flash'
import { createDepixelateEffect, createPixelateEffect } from './pixelate'
import { selectionEffect } from './selection'

export interface JsEffectTemplate {
  id: string
  label: string
  duration: number
  params: EffectParamDefinition[]
}

function numberParam(name: string, defaultValue: number): EffectParamDefinition {
  return {
    definition: { name, type: 'number' } satisfies CustomVarDefinition,
    defaultValue,
  }
}

function stringParam(name: string, defaultValue: string): EffectParamDefinition {
  return {
    definition: { name, type: 'string' } satisfies CustomVarDefinition,
    defaultValue,
  }
}

const pixelate = createPixelateEffect(() => {})
const depixelate = createDepixelateEffect(() => {})

/** Engine JS effect templates exposed by the effects library add menu. */
export const JS_EFFECT_TEMPLATES: JsEffectTemplate[] = [
  {
    id: 'pixelate',
    label: 'Pixelate',
    duration: pixelate.definition.duration,
    params: [numberParam('pixelSize', 16)],
  },
  {
    id: 'depixelate',
    label: 'Depixelate',
    duration: depixelate.definition.duration,
    params: [numberParam('pixelSize', 16)],
  },
  {
    id: 'flash',
    label: 'Flash',
    duration: flashEffect.definition.duration,
    params: [stringParam('color', '#ffffff'), numberParam('opacity', 1)],
  },
  {
    id: 'explosion',
    label: 'Explosion',
    duration: explosionEffect.definition.duration,
    params: [stringParam('color', '#ffd36b'), numberParam('opacity', 1)],
  },
  {
    id: 'poussiere',
    label: 'Dust',
    duration: dustEffect.definition.duration,
    params: [numberParam('opacity', 1)],
  },
  {
    id: 'selection',
    label: 'Tile selection',
    duration: selectionEffect.definition.duration,
    params: [],
  },
]

export function jsEffectTemplate(id: string): JsEffectTemplate | undefined {
  return JS_EFFECT_TEMPLATES.find((template) => template.id === id)
}
