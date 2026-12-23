import { ref } from 'vue'

/**
 * Single source of truth for the floor being edited in the IDE.
 * Runtime gameplay uses `player.floor`; this value is only the editor context.
 */
export const editorFloor = ref(0)
