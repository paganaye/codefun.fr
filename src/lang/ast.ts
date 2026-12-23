/**
 * AST canonique du petit langage de scripts.
 *
 * Une seule AST est partagée par les deux syntaxes (JS-like et Python-like).
 * Les détails d'écriture (espaces, commentaires, lignes vides) restent dans
 * `leadingTrivia` / `trailingTrivia` pour permettre le texte → AST → texte.
 */

export type SourceLanguage = 'js' | 'python'

export interface SourceSpan {
  start: number
  end: number
}

export interface AstNode {
  span?: SourceSpan
  lineComment?: string;
  newLine?: boolean;
}

export interface FileNode extends AstNode {
  kind: 'File'
  language: SourceLanguage
  statements: Statement[]
}

export type Statement =
  | ExpressionStatement
  | AssignmentStatement
  | VariableDeclaration
  | IfStatement
  | WhileStatement
  | BlockStatement
  | BreakStatement
  | ContinueStatement
  | ReturnStatement
  | FunctionDeclaration
  | ForOfStatement
  | SwitchStatement
  | PropertyAssignmentStatement
  | MemberAssignmentStatement
  | BlankLine
  | DirectiveComment
  | InvalidStatement
  | BlockComment

export interface ExpressionStatement extends AstNode {
  kind: 'ExpressionStatement'
  expression: Expression
}

export interface AssignmentStatement extends AstNode {
  kind: 'AssignmentStatement'
  name: string
  value: Expression
}

export interface PropertyAssignmentStatement extends AstNode {
  kind: 'PropertyAssignmentStatement'
  object: string
  property: string
  value: Expression
}

export interface MemberAssignmentStatement extends AstNode {
  kind: 'MemberAssignmentStatement'
  path: string[]
  value: Expression
}

export interface ForOfStatement extends AstNode {
  kind: 'ForOfStatement'
  variable: string
  iterable: Expression
  body: BlockStatement
}

export interface SwitchCase {
  /** Vide pour `default` / `case _`. */
  tests: Expression[]
  body: BlockStatement
}

export interface SwitchStatement extends AstNode {
  kind: 'SwitchStatement'
  expression: Expression
  cases: SwitchCase[]
}

export interface VariableDeclaration extends AstNode {
  kind: 'VariableDeclaration'
  declaration: 'var' | 'let' | 'const'
  name: string
  value: Expression
}

export interface IfStatement extends AstNode {
  kind: 'IfStatement'
  test: Expression
  consequent: BlockStatement
  alternate?: BlockStatement
}

export interface WhileStatement extends AstNode {
  kind: 'WhileStatement'
  test: Expression
  body: BlockStatement
}

export interface BlockStatement extends AstNode {
  kind: 'BlockStatement'
  statements: Statement[]
}

export interface FunctionDeclaration extends AstNode {
  kind: 'FunctionDeclaration'
  name: string
  params: string[]
  body: BlockStatement
}

export interface BreakStatement extends AstNode {
  kind: 'BreakStatement'
}

export interface ContinueStatement extends AstNode {
  kind: 'ContinueStatement'
}

export interface ReturnStatement extends AstNode {
  kind: 'ReturnStatement'
  value?: Expression
}

export interface BlockComment extends AstNode {
  kind: 'BlockComment'
  text: string
}

export interface BlankLine extends AstNode {
  kind: 'BlankLine'
}

/** Commentaire `///` conservé lors des conversions JS <-> Python. */
export interface DirectiveComment extends AstNode {
  kind: 'DirectiveComment'
  text: string
}

/** Ligne non analysable, conservée telle quelle pour l'éditeur. */
export interface InvalidStatement extends AstNode {
  kind: 'InvalidStatement'
  language: SourceLanguage
  text: string
}

export type Expression =
  | StringLiteral
  | NumberLiteral
  | BooleanLiteral
  | NullLiteral
  | Identifier
  | MemberExpression
  | IndexExpression
  | ArrayLiteral
  | ObjectLiteral
  | CallExpression
  | BinaryExpression
  | UnaryExpression
  | ConditionalExpression

export type StringQuote = "'" | '"' | '`'

export interface StringLiteral extends AstNode {
  kind: 'StringLiteral'
  value: string
  /** Guillemet utilisé dans le source, conservé pour le round-trip. */
  quote: StringQuote
}

export interface NumberLiteral extends AstNode {
  kind: 'NumberLiteral'
  value: number
}

export interface BooleanLiteral extends AstNode {
  kind: 'BooleanLiteral'
  value: boolean
}

export interface NullLiteral extends AstNode {
  kind: 'NullLiteral'
}

export interface Identifier extends AstNode {
  kind: 'Identifier'
  name: string
}

export interface MemberExpression extends AstNode {
  kind: 'MemberExpression'
  object: Expression
  property: string
}

export interface IndexExpression extends AstNode {
  kind: 'IndexExpression'
  object: Expression
  index: Expression
}

export interface ArrayLiteral extends AstNode {
  kind: 'ArrayLiteral'
  items: Expression[]
}

export interface ObjectProperty {
  key: string
  value: Expression
}

export interface ObjectLiteral extends AstNode {
  kind: 'ObjectLiteral'
  properties: ObjectProperty[]
}

export interface CallExpression extends AstNode {
  kind: 'CallExpression'
  callee: Expression
  args: Expression[]
}

export interface BinaryExpression extends AstNode {
  kind: 'BinaryExpression'
  operator: BinaryOperator
  left: Expression
  right: Expression
}

export type BinaryOperator =
  | '+'
  | '-'
  | '*'
  | '/'
  | '%'
  | '=='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | 'and'
  | 'or'

export interface UnaryExpression extends AstNode {
  kind: 'UnaryExpression'
  operator: '-' | 'not'
  argument: Expression
}

export interface ConditionalExpression extends AstNode {
  kind: 'ConditionalExpression'
  test: Expression
  consequent: Expression
  alternate: Expression
}
