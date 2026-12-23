/**
 * Limite la profondeur des stacks V8.
 *
 * Les erreurs levées depuis une boucle `requestAnimationFrame` incluent sinon
 * des dizaines de frames navigateur, ce qui rend la console illisible.
 * Firefox n'expose pas `Error.stackTraceLimit` : on ne fait rien dans ce cas.
 */
export function limitStackTraces(limit = 12): void {
  const errorConstructor = Error as ErrorConstructor & { stackTraceLimit?: number }
  if (typeof errorConstructor.stackTraceLimit === 'number') {
    errorConstructor.stackTraceLimit = limit
  }
}
