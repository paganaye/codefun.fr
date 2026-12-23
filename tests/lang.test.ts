import { describe, expect, it } from 'vitest'
import { parseJs, parsePython } from '../src/lang/parse.ts'
import { printJs, printPython } from '../src/lang/print.ts'

function withoutSpans<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (key, item) => (key === 'span' ? undefined : item)))
}

const JS_SOURCE = `x = 1
if (x < 3) {
  message("bonjour")
} else {
  message("non")
}
while (x < 5) {
  x = x + 1
}
message("fini")`

const PYTHON_SOURCE = `x = 1
if x < 3:
    message("bonjour")
else:
    message("non")
while x < 5:
    x = x + 1
message("fini")`

describe('aller-retour du langage', () => {
  it('produit le même AST depuis les deux syntaxes', () => {
    expect(withoutSpans(parseJs(JS_SOURCE).statements)).toEqual(
      withoutSpans(parsePython(PYTHON_SOURCE).statements),
    )
  })

  it('convertit JS -> AST -> Python', () => {
    expect(printPython(parseJs(JS_SOURCE))).toBe(PYTHON_SOURCE)
  })

  it('convertit Python -> AST -> JS', () => {
    expect(printJs(parsePython(PYTHON_SOURCE))).toBe(JS_SOURCE)
  })

  it('conserve Python -> AST -> JS -> AST -> Python', () => {
    const ast = parsePython(PYTHON_SOURCE)
    const js = printJs(ast)
    const roundTrip = parseJs(js)
    expect(withoutSpans(roundTrip.statements)).toEqual(withoutSpans(ast.statements))
    expect(printPython(roundTrip)).toBe(PYTHON_SOURCE)
  })

  it('conserve JS -> AST -> Python -> AST -> JS', () => {
    const ast = parseJs(JS_SOURCE)
    const python = printPython(ast)
    const roundTrip = parsePython(python)
    expect(withoutSpans(roundTrip.statements)).toEqual(withoutSpans(ast.statements))
    expect(printJs(roundTrip)).toBe(JS_SOURCE)
  })

  it('reconstruit les parenthèses de priorité', () => {
    const js = 'x = (a + b) * c'
    const python = 'x = (a + b) * c'
    expect(printJs(parseJs(js))).toBe(js)
    expect(printPython(parsePython(python))).toBe(python)
    expect(printPython(parseJs(js))).toBe(python)
    expect(printJs(parsePython(python))).toBe(js)
  })
})

describe('commentaires et retours à la ligne', () => {
  const JS_WITH_COMMENTS = `// début
x = 1 // fin de ligne
if (x == 1) {
  // dans le bloc
  message("ok")
}`

  const PYTHON_WITH_COMMENTS = `# début
x = 1  # fin de ligne
if x == 1:
    # dans le bloc
    message("ok")`

  it('conserve les commentaires de ligne dans les deux syntaxes', () => {
    expect(withoutSpans(parseJs(JS_WITH_COMMENTS).statements)).toEqual(
      withoutSpans(parsePython(PYTHON_WITH_COMMENTS).statements),
    )
  })

  it('convertit les commentaires JS -> Python', () => {
    expect(printPython(parseJs(JS_WITH_COMMENTS))).toBe(PYTHON_WITH_COMMENTS)
  })

  it('convertit les commentaires Python -> JS', () => {
    expect(printJs(parsePython(PYTHON_WITH_COMMENTS))).toBe(JS_WITH_COMMENTS)
  })
})


describe('blocs sur une ligne', () => {
  it('accepte le if JS sans accolades et le if Python sur une ligne', () => {
    const js = 'if (a) b()'
    const python = 'if a: b()'
    expect(withoutSpans(parseJs(js).statements)).toEqual(withoutSpans(parsePython(python).statements))
  })

  it('imprime les blocs sur une ligne sous forme canonique', () => {
    expect(printJs(parsePython('if a: b()'))).toBe('if (a) {\n  b()\n}')
    expect(printPython(parseJs('if (a) b()'))).toBe('if a:\n    b()')
  })
})
