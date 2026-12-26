export interface CodefunApiOptions {
  target: Record<string, unknown>
  getVariable(name: string): unknown
  getVariableNames(): string[]
  hasVariable(name: string): boolean
  setVariable(name: string, value: unknown): void
}

/** Public JS facade: API members win, then live game variables. */
export function createCodefunApi(options: CodefunApiOptions): Record<string, unknown> {
  const { target } = options
  return new Proxy(target, {
    get(target, property, receiver) {
      if (typeof property !== 'string') return Reflect.get(target, property, receiver)
      if (Reflect.has(target, property)) return Reflect.get(target, property, receiver)
      if (property === 'then') return undefined
      return options.getVariable(property)
    },
    set(target, property, value, receiver) {
      if (typeof property !== 'string') return Reflect.set(target, property, value, receiver)
      if (Reflect.has(target, property)) {
        throw new Error(`Cannot assign to codefun API: ${property}`)
      }
      options.setVariable(property, value)
      return true
    },
    has(target, property) {
      if (typeof property !== 'string') return Reflect.has(target, property)
      return Reflect.has(target, property) || options.hasVariable(property)
    },
    ownKeys(target) {
      return [...new Set([...Reflect.ownKeys(target), ...options.getVariableNames()])]
    },
    getOwnPropertyDescriptor(target, property) {
      if (
        typeof property === 'string' &&
        !Reflect.has(target, property) &&
        options.hasVariable(property)
      ) {
        return {
          configurable: true,
          enumerable: true,
          writable: true,
          value: options.getVariable(property),
        }
      }
      return Reflect.getOwnPropertyDescriptor(target, property)
    },
    deleteProperty(target, property) {
      if (
        typeof property === 'string' &&
        (Reflect.has(target, property) || options.hasVariable(property))
      ) {
        throw new Error(`Cannot delete codefun API: ${property}`)
      }
      return Reflect.deleteProperty(target, property)
    },
  }) as Record<string, unknown>
}
