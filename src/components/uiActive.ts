import { inject, type InjectionKey, type Ref } from 'vue'

/** Visibility of a host overlay (the IDE), provided to its embedded editors. */
export const UI_ACTIVE: InjectionKey<Ref<boolean>> = Symbol('ui-active')

/** True unless an enclosing host explicitly marked itself inactive. */
export function isUiActive(active: Ref<boolean> | null | undefined): boolean {
  return !active || active.value
}

/** Injects the host visibility, or null when the editor is used standalone. */
export function injectUiActive(): Ref<boolean> | null {
  return inject(UI_ACTIVE, null)
}
