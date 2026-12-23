/** Référence à une chaîne passée en premier argument d'un appel du script. */
export interface ScriptStringRef {
  /** Nom de la fonction appelée, par exemple `play` ou `stop`. */
  call: string
  /** Contenu de la chaîne, sans les guillemets. */
  value: string
  /** Début du contenu dans le document CodeMirror. */
  from: number
  /** Fin du contenu dans le document CodeMirror. */
  to: number
}

/** Contexte du curseur, utilisé par l'assistant d'assets de l'éditeur. */
export interface ScriptCursorInfo {
  line: number
  column: number
  /** Offset absolu du curseur dans le document. */
  offset: number
  lineText: string
  /** Appel contenant une chaîne, le plus proche du curseur. */
  stringRef: ScriptStringRef | null
}

export interface ScriptEditorApi {
  goToLine(line: number, column?: number): void
  insertText(text: string): void
  replaceRange(from: number, to: number, text: string): void
}

/** Variable ou référence insérable depuis la barre Source. */
export interface ScriptInsertVariable {
  /** Texte inséré dans le script, par exemple `bag.apple`. */
  value: string
  /** Libellé affiché dans la liste. */
  label: string
  /** Groupe de la liste, par exemple `Items` ou `Characters`. */
  group: string
  /** Description affichée en infobulle. */
  description?: string
  /** Current runtime value, shown directly in the list. */
  currentValue?: string
}

/** Fonction de script insérable depuis la liste des commandes. */
export interface ScriptInsertFunction {
  name: string
  params: string[]
  source: 'map' | 'game'
}

/** Secondary action shown on an entry in the Open menu. */
export interface ScriptOpenOptionAction {
  id: string
  title: string
  iconPaths?: string[]
}

/** Entry used by the script and workspace Open menus. */
export interface ScriptOpenOption {
  id: string
  label: string
  group?: string
  disabled?: boolean
  iconPaths?: string[]
  secondaryAction?: ScriptOpenOptionAction
}

/** Asset disponible dans l'autocomplétion et les pastilles du code. */
export interface ScriptCompletionAsset {
  id: string
  name: string
  kind: 'effect' | 'music' | 'sound' | 'item'
  /** Item icon, when the asset describes an item. */
  iconUrl?: string
}

export type ScriptAssetAction = 'preview' | 'change'

/** Remplace localement l'identifiant d'un asset dans le bon éditeur. */
export type ScriptAssetReplace = (id: string) => void

/** Valeurs simples pouvant être injectées dans une fonction testée. */
export type ScriptTestArgument = string | number | boolean | null

/** Demande de test d'un trigger ou d'une fonction depuis une ligne de code. */
export type ScriptTestRequest =
  | {
    kind: 'walk' | 'interact' | 'npc-spawn' | 'npc-interact'
    x: number
    y: number
    floor: number
  }
  | {
    kind: 'function'
    name: string
    args: ScriptTestArgument[]
  }

/** Case ciblée par la fonction sous le curseur. */
export interface ScriptFunctionTarget {
  kind: 'walk' | 'interact' | 'npc-spawn' | 'npc-interact'
  x: number
  y: number
  floor: number
}
