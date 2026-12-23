import type {
  AssignmentStatement,
  BinaryOperator,
  BlockStatement,
  CallExpression,
  Expression,
  FileNode,
  ForOfStatement,
  FunctionDeclaration,
  ObjectLiteral,
  SwitchCase,
  SwitchStatement,
  IfStatement,
  Statement,
  VariableDeclaration,
  WhileStatement,
} from './ast'
import { tokenizeJs, tokenizePython, type Token, type TokenKind } from './tokenize.ts'

export class ParseError extends Error {
  readonly line?: number
  readonly column?: number

  constructor(message: string, token?: Token) {
    super(message)
    this.name = 'ParseError'
    if (token) {
      this.line = token.line
      this.column = token.column
    }
  }
}

class ParserBase {
  protected position = 0
  protected previousEnd = 0
  protected readonly tokens: Token[]
  protected readonly source: string
  protected readonly recover: boolean

  constructor(tokens: Token[], source: string, recover = true) {
    this.tokens = tokens
    this.source = source
    this.recover = recover
  }

  protected current(offset = 0): Token {
    return this.tokens[Math.min(this.position + offset, this.tokens.length - 1)]!
  }

  protected consume(): Token {
    const token = this.current()
    if (token.kind !== 'eof') this.position++
    this.previousEnd = token.end
    return token
  }

  /** Attache la plage source d'un nœud AST. */
  protected finish<const T extends object>(node: T, start: number, end = this.previousEnd): T & { span: { start: number; end: number } } {
    return Object.assign(node, { span: { start, end } })
  }

  protected is(value: string, offset = 0): boolean {
    return this.current(offset).value === value
  }

  protected match(value: string): boolean {
    if (!this.is(value)) return false
    this.consume()
    return true
  }

  protected fail(message: string, token = this.current()): never {
    throw new ParseError(message, token)
  }

  protected expect(value: string): Token {
    if (!this.is(value)) this.fail(`Expected ${value}`)
    return this.consume()
  }

  protected expectKind(kind: TokenKind): Token {
    if (this.current().kind !== kind) this.fail(`Expected ${kind}`)
    return this.consume()
  }

  private expressionToken(): Token {
    return this.current()
  }

  private consumeExpressionToken(): Token {
    return this.consume()
  }

  /** Dans une parenthèse ou un littéral, un retour à la ligne n'est pas une
   * fin d'expression : on l'ignore explicitement. */
  protected skipExpressionNewlines(): void {
    while (this.current().kind === 'newline') this.consume()
  }

  /** Attache un commentaire de fin de ligne au statement et le consomme. */
  protected attachTrailingComment(statement: Statement): void {
    const trailing = this.current()
    if (trailing.kind !== 'comment' && trailing.kind !== 'block-comment') return
    const raw = this.source.slice(trailing.start, trailing.end)
    if (raw.startsWith('///')) return
    statement.lineComment = trailing.value
    this.consume()
  }

  protected parseExpression(): Expression {
    return this.parseOr()
  }

  private binary(operator: BinaryOperator, left: Expression, right: Expression): Expression {
    const start = left.span?.start ?? right.span?.start ?? this.previousEnd
    const end = right.span?.end ?? this.previousEnd
    return this.finish({ kind: 'BinaryExpression', operator, left, right }, start, end)
  }

  protected parseOr(): Expression {
    let left = this.parseAnd()
    while (true) {
      const token = this.expressionToken()
      if (token.value !== 'or' && token.value !== '||') break
      this.consumeExpressionToken()
      const right = this.parseAnd()
      left = this.binary('or', left, right)
    }
    return left
  }

  private parseAnd(): Expression {
    let left = this.parseEquality()
    while (true) {
      const token = this.expressionToken()
      if (token.value !== 'and' && token.value !== '&&') break
      this.consumeExpressionToken()
      const right = this.parseEquality()
      left = { kind: 'BinaryExpression', operator: 'and', left, right }
    }
    return left
  }

  private parseEquality(): Expression {
    let left = this.parseComparison()
    while (true) {
      const token = this.expressionToken()
      if (token.value !== '==' && token.value !== '!=') break
      this.consumeExpressionToken()
      const right = this.parseComparison()
      left = this.binary(token.value as BinaryOperator, left, right)
    }
    return left
  }

  private parseComparison(): Expression {
    let left = this.parseAdditive()
    while (true) {
      const token = this.expressionToken()
      if (!['<', '<=', '>', '>='].includes(token.value)) break
      this.consumeExpressionToken()
      const right = this.parseAdditive()
      left = this.binary(token.value as BinaryOperator, left, right)
    }
    return left
  }

  private parseAdditive(): Expression {
    let left = this.parseMultiplicative()
    while (true) {
      const token = this.expressionToken()
      if (token.value !== '+' && token.value !== '-') break
      this.consumeExpressionToken()
      const right = this.parseMultiplicative()
      left = this.binary(token.value as BinaryOperator, left, right)
    }
    return left
  }

  private parseMultiplicative(): Expression {
    let left = this.parseUnary()
    while (true) {
      const token = this.expressionToken()
      if (!['*', '/', '%'].includes(token.value)) break
      this.consumeExpressionToken()
      const right = this.parseUnary()
      left = this.binary(token.value as BinaryOperator, left, right)
    }
    return left
  }

  private parseUnary(): Expression {
    const token = this.expressionToken()
    if (token.value === '-' || token.value === 'not' || token.value === '!') {
      this.consumeExpressionToken()
      const argument = this.parseUnary()
      return this.finish({
        kind: 'UnaryExpression',
        operator: token.value === '-' ? '-' : 'not',
        argument,
      }, token.start, argument.span?.end ?? this.previousEnd)
    }
    return this.parsePrimary()
  }

  /** Chaînes `objet.methode(...)`, `objet[cle]`, etc. après une expression. */
  private parsePostfix(base: Expression): Expression {
    let expression = base
    while (true) {
      if (this.expressionToken().value === '.') {
        this.consumeExpressionToken()
        const property = this.expectKind('identifier').value
        expression = this.finish(
          { kind: 'MemberExpression', object: expression, property },
          expression.span?.start ?? this.previousEnd,
        )
        continue
      }
      if (this.expressionToken().value === '[') {
        this.consumeExpressionToken()
        const index = this.parseExpression()
        this.expect(']')
        expression = this.finish(
          { kind: 'IndexExpression', object: expression, index },
          expression.span?.start ?? this.previousEnd,
        )
        continue
      }
      if (this.expressionToken().value === '(') {
        this.consumeExpressionToken()
        this.skipExpressionNewlines()
        const args: Expression[] = []
        if (this.expressionToken().value !== ')') {
          while (true) {
            args.push(this.parseExpression())
            this.skipExpressionNewlines()
            if (!this.match(',')) break
            this.skipExpressionNewlines()
          }
        }
        this.expect(')')
        expression = this.finish(
          { kind: 'CallExpression', callee: expression, args },
          expression.span?.start ?? this.previousEnd,
        )
        continue
      }
      break
    }
    return expression
  }

  private parsePrimary(): Expression {
    const token = this.expressionToken()
    if (token.kind === 'number') {
      this.consumeExpressionToken()
      return this.finish({ kind: 'NumberLiteral', value: Number(token.value) }, token.start, token.end)
    }
    if (token.kind === 'string') {
      this.consumeExpressionToken()
      const rawQuote = this.source[token.start]
      const quote = rawQuote === "'" || rawQuote === '"' || rawQuote === '`' ? rawQuote : '"'
      return this.finish({ kind: 'StringLiteral', value: token.value, quote }, token.start, token.end)
    }
    if (token.value === 'true' || token.value === 'True') {
      this.consumeExpressionToken()
      return this.finish({ kind: 'BooleanLiteral', value: true }, token.start, token.end)
    }
    if (token.value === 'false' || token.value === 'False') {
      this.consumeExpressionToken()
      return this.finish({ kind: 'BooleanLiteral', value: false }, token.start, token.end)
    }
    if (token.value === 'null' || token.value === 'None') {
      this.consumeExpressionToken()
      return this.finish({ kind: 'NullLiteral' }, token.start, token.end)
    }
    if (token.kind === 'identifier') {
      this.consumeExpressionToken()
      let callee: Expression = this.finish({ kind: 'Identifier', name: token.value }, token.start, token.end)
      while (true) {
        if (this.expressionToken().value === '.') {
          this.consumeExpressionToken()
          const property = this.expectKind('identifier').value
          callee = this.finish(
            { kind: 'MemberExpression', object: callee, property },
            callee.span?.start ?? this.previousEnd,
          )
          continue
        }
        if (this.expressionToken().value === '[') {
          this.consumeExpressionToken()
          const index = this.parseExpression()
          this.expect(']')
          callee = this.finish(
            { kind: 'IndexExpression', object: callee, index },
            callee.span?.start ?? this.previousEnd,
          )
          continue
        }
        break
      }
      if (this.expressionToken().value !== '(') return callee
      this.consumeExpressionToken()
      this.skipExpressionNewlines()
      const args: Expression[] = []
      if (this.expressionToken().value !== ')') {
        while (true) {
          args.push(this.parseExpression())
          this.skipExpressionNewlines()
          if (!this.match(',')) break
          this.skipExpressionNewlines()
        }
      }
      this.expect(')')
      const call: CallExpression = this.finish(
        { kind: 'CallExpression', callee, args },
        callee.span?.start ?? this.previousEnd,
      )
      return this.parsePostfix(call)
    }
    if (token.value === '[') {
      this.consumeExpressionToken()
      this.skipExpressionNewlines()
      const items: Expression[] = []
      if (this.expressionToken().value !== ']') {
        while (true) {
          items.push(this.parseExpression())
          this.skipExpressionNewlines()
          if (!this.match(',')) break
          this.skipExpressionNewlines()
        }
      }
      this.expect(']')
      return this.finish({ kind: 'ArrayLiteral', items }, token.start, this.previousEnd)
    }
    if (token.value === '(') {
      this.consumeExpressionToken()
      this.skipExpressionNewlines()
      const expression = this.parseExpression()
      this.skipExpressionNewlines()
      this.expect(')')
      return expression
    }
    if (token.value === '{') {
      this.consumeExpressionToken()
      this.skipExpressionNewlines()
      const properties: ObjectLiteral['properties'] = []
      while (!this.is('}')) {
        const keyToken = this.current()
        if (keyToken.kind !== 'identifier' && keyToken.kind !== 'string') {
          this.fail('Object key expected')
        }
        this.consumeExpressionToken()
        const key = keyToken.value
        this.expect(':')
        this.skipExpressionNewlines()
        properties.push({ key, value: this.parseExpression() })
        this.skipExpressionNewlines()
        if (!this.match(',')) break
        this.skipExpressionNewlines()
      }
      this.expect('}')
      return this.finish({ kind: 'ObjectLiteral', properties }, token.start, this.previousEnd)
    }
    this.fail(`Expression expected, got ${token.value || token.kind}`, token)
  }
}

class JsParser extends ParserBase {
  protected parseExpression(): Expression {
    const test = this.parseOr()
    if (!this.match('?')) return test
    const consequent = this.parseExpression()
    this.expect(':')
    const alternate = this.parseExpression()
    return this.finish(
      { kind: 'ConditionalExpression', test, consequent, alternate },
      test.span?.start ?? this.previousEnd,
      alternate.span?.end ?? this.previousEnd,
    )
  }

  parseFile(): FileNode {
    return this.finish({ kind: 'File', language: 'js', statements: this.parseStatements(false) }, 0, this.source.length)
  }

  private skipSeparators(): number {
    let newlines = 0
    while (this.current().kind === 'newline' || this.is(';')) {
      if (this.current().kind === 'newline') newlines++
      this.consume()
    }
    return newlines
  }

  private parseStatements(stopAtBrace: boolean): Statement[] {
    const statements: Statement[] = []
    if (this.skipSeparators() >= 2) statements.push({ kind: 'BlankLine' })
    while (this.current().kind !== 'eof') {
      if (stopAtBrace && this.is('}')) break
      const token = this.current()
      if (token.kind === 'comment' || token.kind === 'block-comment') {
        const raw = this.source.slice(token.start, token.end)
        if (raw.startsWith('///')) {
          statements.push({ kind: 'DirectiveComment', text: raw.slice(3).trim() })
        } else {
          statements.push({ kind: 'BlockComment', text: token.value })
        }
        this.consume()
        this.skipSeparators()
        continue
      }
      const start = token.start
      try {
        const statement = this.finish(this.parseStatement(), start)
        this.attachTrailingComment(statement)
        statements.push(statement)
      } catch (error) {
        if (!this.recover) throw error
        const recoveryStart = this.position
        statements.push(this.invalidStatement(start))
        // Après une erreur, la récupération doit toujours avancer. Sinon un
        // `}` isolé (par exemple une accolade fermante déséquilibrée) laisse
        // la boucle sur le même token et gèle l'éditeur.
        if (this.position === recoveryStart && this.current().kind !== 'eof') {
          if (!(stopAtBrace && this.is('}'))) this.consume()
        }
      }
      if (this.skipSeparators() >= 2 && this.current().kind !== 'eof' && !(stopAtBrace && this.is('}'))) {
        statements.push({ kind: 'BlankLine' })
      }
    }
    return statements
  }

  private parseStatement(): Statement {
    if (this.is('function')) return this.parseFunction()
    if (this.current().kind === 'identifier') {
      const path = [this.current().value]
      let offset = 1
      while (this.current(offset).value === '.' && this.current(offset + 1).kind === 'identifier') {
        path.push(this.current(offset + 1).value)
        offset += 2
      }
      const operator = this.current(offset).value
      if (path.length > 1 && ['=', '+=', '-=', '*=', '/='].includes(operator)) {
        this.consume()
        for (let i = 1; i < path.length; i++) {
          this.expect('.')
          this.expectKind('identifier')
        }
        this.consume()
        const right = this.parseExpression()
        if (operator === '=') {
          return { kind: 'MemberAssignmentStatement', path, value: right }
        }
        let left: Expression = { kind: 'Identifier', name: path[0]! }
        for (let i = 1; i < path.length; i++) {
          left = { kind: 'MemberExpression', object: left, property: path[i]! }
        }
        return {
          kind: 'MemberAssignmentStatement',
          path,
          value: {
            kind: 'BinaryExpression',
            operator: operator[0] as '+' | '-' | '*' | '/',
            left,
            right,
          },
        }
      }
      if (path.length === 1 && ['+=', '-=', '*=', '/='].includes(operator)) {
        this.consume()
        this.consume()
        return {
          kind: 'AssignmentStatement',
          name: path[0]!,
          value: {
            kind: 'BinaryExpression',
            operator: operator[0] as '+' | '-' | '*' | '/',
            left: { kind: 'Identifier', name: path[0]! },
            right: this.parseExpression(),
          },
        }
      }
    }
    if (this.is('for')) return this.parseForOf()
    if (this.is('switch')) return this.parseSwitch()
    if (this.is('if')) return this.parseIf()
    if (this.is('while')) return this.parseWhile()
    if (this.is('return')) {
      this.consume()
      if (this.is('}') || this.current().kind === 'newline' || this.current().kind === 'eof') {
        return { kind: 'ReturnStatement' }
      }
      return { kind: 'ReturnStatement', value: this.parseExpression() }
    }
    if (this.is('return')) {
      this.consume()
      if (this.current().kind === 'newline' || this.current().kind === 'dedent' || this.current().kind === 'eof') {
        return { kind: 'ReturnStatement' }
      }
      return { kind: 'ReturnStatement', value: this.parseExpression() }
    }
    if (this.is('break')) {
      this.consume()
      return { kind: 'BreakStatement' }
    }
    if (this.is('continue')) {
      this.consume()
      return { kind: 'ContinueStatement' }
    }
    if (this.is('let') || this.is('const') || this.is('var')) {
      return this.parseVariableDeclaration()
    }
    if (this.current().kind === 'identifier' && this.current(1).value === '=') {
      return this.parseAssignment(false)
    }
    const expression = this.parseExpression()
    return this.finish(
      { kind: 'ExpressionStatement', expression },
      expression.span?.start ?? this.previousEnd,
      expression.span?.end ?? this.previousEnd,
    )
  }

  private parseSwitch(): SwitchStatement {
    const start = this.current().start
    this.expect('switch')
    this.expect('(')
    const expression = this.parseExpression()
    this.expect(')')
    this.expect('{')
    const cases: SwitchCase[] = []
    let pendingTests: Expression[] = []
    this.skipSeparators()
    while (this.current().kind !== 'eof' && !this.is('}')) {
      if (this.is('case')) {
        this.consume()
        const test = this.parseExpression()
        this.expect(':')
        this.skipSeparators()
        if (this.is('case') || this.is('default') || this.is('}')) {
          pendingTests.push(test)
          continue
        }
        const body = this.parseCaseBody()
        const last = body.statements.at(-1)
        if (last && last.kind !== 'BreakStatement' && last.kind !== 'ReturnStatement') {
          this.fail('break expected at the end of each non-empty case')
        }
        cases.push({ tests: [...pendingTests, test], body })
        pendingTests = []
        continue
      }
      if (this.is('default')) {
        this.consume()
        this.expect(':')
        this.skipSeparators()
        const body = this.parseCaseBody()
        const last = body.statements.at(-1)
        if (last && last.kind !== 'BreakStatement' && last.kind !== 'ReturnStatement') {
          this.fail('break expected at the end of each non-empty case')
        }
        cases.push({ tests: [], body })
        continue
      }
      this.fail('case or default expected')
    }
    this.expect('}')
    return this.finish({ kind: 'SwitchStatement', expression, cases }, start)
  }

  private parseCaseBody(): BlockStatement {
    const start = this.current().start
    const statements: Statement[] = []
    this.skipSeparators()
    while (this.current().kind !== 'eof' && !this.is('case') && !this.is('default') && !this.is('}')) {
      const token = this.current()
      if (token.kind === 'comment' || token.kind === 'block-comment') {
        const raw = this.source.slice(token.start, token.end)
        statements.push(
          raw.startsWith('///')
            ? { kind: 'DirectiveComment', text: raw.slice(3).trim() }
            : { kind: 'BlockComment', text: token.value },
        )
        this.consume()
        this.skipSeparators()
        continue
      }
      const start = token.start
      try {
        const statement = this.finish(this.parseStatement(), start)
        this.attachTrailingComment(statement)
        statements.push(statement)
      } catch (error) {
        if (!this.recover) throw error
        statements.push(this.invalidStatement(start))
      }
      this.skipSeparators()
    }
    return this.finish({ kind: 'BlockStatement', statements }, start)
  }

  private parseForOf(): ForOfStatement {
    const start = this.current().start
    this.expect('for')
    this.expect('(')
    if (this.is('const') || this.is('let') || this.is('var')) this.consume()
    const variable = this.expectKind('identifier').value
    let iterable: Expression
    if (this.match('=')) {
      const from = this.parseExpression()
      if (!this.is('to')) this.fail('expected `to`')
      this.consume()
      const to = this.parseExpression()
      iterable = {
        kind: 'CallExpression',
        callee: { kind: 'Identifier', name: 'range' },
        args: [
          from,
          {
            kind: 'BinaryExpression',
            operator: '+',
            left: to,
            right: { kind: 'NumberLiteral', value: 1 },
          },
        ],
      }
    } else {
      this.expect('of')
      iterable = this.parseExpression()
    }
    this.expect(')')
    return this.finish({ kind: 'ForOfStatement', variable, iterable, body: this.parseBlock() }, start)
  }

  private parseVariableDeclaration(): VariableDeclaration {
    const start = this.current().start
    const declaration = this.consume().value as 'var' | 'let' | 'const'
    const name = this.expectKind('identifier').value
    this.expect('=')
    return this.finish({ kind: 'VariableDeclaration', declaration, name, value: this.parseExpression() }, start)
  }

  private parseFunction(): FunctionDeclaration {
    const start = this.current().start
    this.expect('function')
    const name = this.expectKind('identifier').value
    this.expect('(')
    this.skipExpressionNewlines()
    const params: string[] = []
    if (!this.is(')')) {
      while (true) {
        params.push(this.expectKind('identifier').value)
        this.skipExpressionNewlines()
        if (!this.match(',')) break
        this.skipExpressionNewlines()
      }
    }
    this.expect(')')
    return this.finish({ kind: 'FunctionDeclaration', name, params, body: this.parseBlock() }, start)
  }

  private parseAssignment(_declaration: boolean): AssignmentStatement {
    const start = this.current().start
    if (_declaration) this.consume()
    const name = this.expectKind('identifier').value
    this.expect('=')
    return this.finish({ kind: 'AssignmentStatement', name, value: this.parseExpression() }, start)
  }

  private parseBlock(): BlockStatement {
    const start = this.current().start
    this.expect('{')
    const statements = this.parseStatements(true)
    this.expect('}')
    return this.finish({ kind: 'BlockStatement', statements }, start)
  }

  private parseSuite(): BlockStatement {
    if (this.is('{')) return this.parseBlock()
    const start = this.current().start
    const statement = this.finish(this.parseStatement(), start)
    return this.finish({ kind: 'BlockStatement', statements: [statement] }, start)
  }

  private parseIf(): IfStatement {
    const start = this.current().start
    this.expect('if')
    this.expect('(')
    const test = this.parseExpression()
    this.expect(')')
    const consequent = this.parseSuite()
    let alternate: BlockStatement | undefined
    // En JS, `else` peut être sur la ligne suivante après un if sans accolades.
    const beforeElse = this.position
    while (this.current().kind === 'newline') this.consume()
    if (this.match('else')) alternate = this.parseSuite()
    else this.position = beforeElse
    return this.finish({ kind: 'IfStatement', test, consequent, alternate }, start)
  }

  private parseWhile(): WhileStatement {
    const start = this.current().start
    this.expect('while')
    this.expect('(')
    const test = this.parseExpression()
    this.expect(')')
    return this.finish({ kind: 'WhileStatement', test, body: this.parseSuite() }, start)
  }

  private invalidStatement(start: number): Statement {
    let end = start
    while (this.current().kind !== 'eof' && this.current().kind !== 'newline' && !this.is('}')) {
      end = this.consume().end
    }
    return this.finish({ kind: 'InvalidStatement', language: 'js', text: this.source.slice(start, end).trim() }, start, end)
  }
}

class PythonParser extends ParserBase {
  protected parseExpression(): Expression {
    const consequent = this.parseOr()
    if (!this.match('if')) return consequent
    const test = this.parseExpression()
    this.expect('else')
    const alternate = this.parseExpression()
    return this.finish(
      { kind: 'ConditionalExpression', test, consequent, alternate },
      consequent.span?.start ?? this.previousEnd,
      alternate.span?.end ?? this.previousEnd,
    )
  }

  parseFile(): FileNode {
    return this.finish({ kind: 'File', language: 'python', statements: this.parseStatements(true) }, 0, this.source.length)
  }

  private skipNewlines(): number {
    let count = 0
    while (this.current().kind === 'newline') {
      count++
      this.consume()
    }
    return count
  }

  private parseStatements(stopAtDedent: boolean): Statement[] {
    const statements: Statement[] = []
    if (this.skipNewlines() >= 2) statements.push({ kind: 'BlankLine' })
    while (this.current().kind !== 'eof') {
      if (stopAtDedent && this.current().kind === 'dedent') break
      if (this.current().kind === 'indent') {
        this.consume()
        continue
      }
      const token = this.current()
      if (token.kind === 'comment' || token.kind === 'block-comment') {
        if (token.kind === 'comment' && token.value.startsWith('///')) {
          statements.push({ kind: 'DirectiveComment', text: token.value.slice(3).trim() })
        } else {
          statements.push({ kind: 'BlockComment', text: token.value })
        }
        this.consume()
        this.skipNewlines()
        continue
      }
      const start = token.start
      try {
        const statement = this.finish(this.parseStatement(), start)
        const trailing = this.current()
        if (trailing.kind === 'comment' || trailing.kind === 'block-comment') {
          if (!(trailing.kind === 'comment' && trailing.value.startsWith('///'))) {
            statement.lineComment = trailing.value
            this.consume()
          }
        }
        statements.push(statement)
      } catch (error) {
        if (!this.recover) throw error
        statements.push(this.invalidStatement(start))
      }
      let newlines = 0
      if (this.current().kind === 'newline') {
        newlines++
        this.consume()
      }
      newlines += this.skipNewlines()
      if (newlines >= 2 && this.current().kind !== 'eof' && this.current().kind !== 'dedent') {
        statements.push({ kind: 'BlankLine' })
      }
    }
    return statements
  }

  private parseStatement(): Statement {
    if (this.is('def')) return this.parseFunction()
    if (this.current().kind === 'identifier') {
      const path = [this.current().value]
      let offset = 1
      while (this.current(offset).value === '.' && this.current(offset + 1).kind === 'identifier') {
        path.push(this.current(offset + 1).value)
        offset += 2
      }
      const operator = this.current(offset).value
      if (path.length > 1 && ['=', '+=', '-=', '*=', '/='].includes(operator)) {
        this.consume()
        for (let i = 1; i < path.length; i++) {
          this.expect('.')
          this.expectKind('identifier')
        }
        this.consume()
        const right = this.parseExpression()
        if (operator === '=') {
          return { kind: 'MemberAssignmentStatement', path, value: right }
        }
        let left: Expression = { kind: 'Identifier', name: path[0]! }
        for (let i = 1; i < path.length; i++) {
          left = { kind: 'MemberExpression', object: left, property: path[i]! }
        }
        return {
          kind: 'MemberAssignmentStatement',
          path,
          value: {
            kind: 'BinaryExpression',
            operator: operator[0] as '+' | '-' | '*' | '/',
            left,
            right,
          },
        }
      }
      if (path.length === 1 && ['+=', '-=', '*=', '/='].includes(operator)) {
        this.consume()
        this.consume()
        return {
          kind: 'AssignmentStatement',
          name: path[0]!,
          value: {
            kind: 'BinaryExpression',
            operator: operator[0] as '+' | '-' | '*' | '/',
            left: { kind: 'Identifier', name: path[0]! },
            right: this.parseExpression(),
          },
        }
      }
    }
    if (this.is('for')) return this.parseForOf()
    if (this.is('match')) return this.parseMatch()
    if (this.is('if')) return this.parseIf()
    if (this.is('while')) return this.parseWhile()
    if (this.is('break')) {
      this.consume()
      return { kind: 'BreakStatement' }
    }
    if (this.is('continue')) {
      this.consume()
      return { kind: 'ContinueStatement' }
    }
    if (this.current().kind === 'identifier' && this.current(1).value === '=') {
      const name = this.consume().value
      this.expect('=')
      return { kind: 'AssignmentStatement', name, value: this.parseExpression() }
    }
    const expression = this.parseExpression()
    return this.finish(
      { kind: 'ExpressionStatement', expression },
      expression.span?.start ?? this.previousEnd,
      expression.span?.end ?? this.previousEnd,
    )
  }

  private parseMatch(): SwitchStatement {
    const start = this.current().start
    this.expect('match')
    const expression = this.parseExpression()
    this.expect(':')
    this.expectKind('newline')
    this.skipNewlines()
    this.expectKind('indent')
    const cases: SwitchCase[] = []
    while (this.current().kind !== 'dedent' && this.current().kind !== 'eof') {
      this.expect('case')
      let first = this.parseExpression()
      const tests: Expression[] = [first]
      while (this.match('|')) tests.push(this.parseExpression())
      this.expect(':')
      const body = this.parseSuite()
      cases.push({
        tests:
          tests.length === 1 && tests[0]?.kind === 'Identifier' && tests[0].name === '_'
            ? []
            : tests,
        body,
      })
      this.skipNewlines()
    }
    this.expectKind('dedent')
    return this.finish({ kind: 'SwitchStatement', expression, cases }, start)
  }

  private parseForOf(): ForOfStatement {
    const start = this.current().start
    this.expect('for')
    const variable = this.expectKind('identifier').value
    this.expect('in')
    const iterable = this.parseExpression()
    this.expect(':')
    return this.finish({ kind: 'ForOfStatement', variable, iterable, body: this.parseSuite() }, start)
  }

  private parseFunction(): FunctionDeclaration {
    const start = this.current().start
    this.expect('def')
    const name = this.expectKind('identifier').value
    this.expect('(')
    const params: string[] = []
    if (!this.is(')')) {
      while (true) {
        params.push(this.expectKind('identifier').value)
        if (!this.match(',')) break
      }
    }
    this.expect(')')
    this.expect(':')
    return this.finish({ kind: 'FunctionDeclaration', name, params, body: this.parseSuite() }, start)
  }

  private parseBlock(): BlockStatement {
    const start = this.current().start
    this.expectKind('newline')
    this.skipNewlines()
    this.expectKind('indent')
    const statements = this.parseStatements(true)
    this.expectKind('dedent')
    return this.finish({ kind: 'BlockStatement', statements }, start)
  }

  private parseSuite(): BlockStatement {
    if (this.current().kind === 'newline') return this.parseBlock()
    const start = this.current().start
    const statement = this.finish(this.parseStatement(), start)
    return this.finish({ kind: 'BlockStatement', statements: [statement] }, start)
  }

  private parseIf(): IfStatement {
    const start = this.current().start
    this.expect('if')
    return this.parseIfTail(start)
  }

  private parseElif(): IfStatement {
    const start = this.current().start
    this.expect('elif')
    return this.parseIfTail(start)
  }

  private parseIfTail(start: number): IfStatement {
    const test = this.parseExpression()
    this.expect(':')
    const consequent = this.parseSuite()
    let alternate: BlockStatement | undefined
    if (this.is('elif')) {
      const nested = this.parseElif()
      alternate = { kind: 'BlockStatement', statements: [nested] }
    } else if (this.match('else')) {
      this.expect(':')
      alternate = this.parseSuite()
    }
    return this.finish({ kind: 'IfStatement', test, consequent, alternate }, start)
  }

  private parseWhile(): WhileStatement {
    const start = this.current().start
    this.expect('while')
    const test = this.parseExpression()
    this.expect(':')
    return this.finish({ kind: 'WhileStatement', test, body: this.parseSuite() }, start)
  }

  private invalidStatement(start: number): Statement {
    let end = start
    while (this.current().kind !== 'eof' && this.current().kind !== 'newline' && this.current().kind !== 'dedent') {
      end = this.consume().end
    }
    return this.finish({ kind: 'InvalidStatement', language: 'python', text: this.source.slice(start, end).trim() }, start, end)
  }
}

export function parseJs(source: string): FileNode {
  return new JsParser(tokenizeJs(source), source).parseFile()
}

/** Variante stricte : la moindre erreur de syntaxe est renvoyée. */
export function parseJsStrict(source: string): FileNode {
  return new JsParser(tokenizeJs(source), source, false).parseFile()
}

export function parsePython(source: string): FileNode {
  return new PythonParser(tokenizePython(source), source).parseFile()
}

/** Nœud pouvant apparaître dans une chaîne de parents AST. */
export type AstPathNode = FileNode | Statement | Expression

/** Chaîne des nœuds AST contenant l'offset, de la racine vers le nœud le plus précis. */
export function astPathAtOffset(file: FileNode, offset: number): AstPathNode[] {
  function visit(value: unknown, path: AstPathNode[]): AstPathNode[] | null {
    if (!value || typeof value !== 'object') return null
    if (Array.isArray(value)) {
      for (const item of value) {
        const found = visit(item, path)
        if (found) return found
      }
      return null
    }
    const record = value as Record<string, unknown>
    const span = record.span as { start?: unknown; end?: unknown } | undefined
    if (
      typeof record.kind === 'string' &&
      span &&
      typeof span.start === 'number' &&
      typeof span.end === 'number'
    ) {
      if (offset < span.start || offset > span.end) return null
      const node = record as unknown as AstPathNode
      const nextPath = [...path, node]
      for (const [key, child] of Object.entries(record)) {
        if (key === 'span' || key === 'kind' || key === 'lineComment') continue
        const found = visit(child, nextPath)
        if (found) return found
      }
      return nextPath
    }
    for (const child of Object.values(record)) {
      const found = visit(child, path)
      if (found) return found
    }
    return null
  }
  return visit(file, []) ?? []
}
