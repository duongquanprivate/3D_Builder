/**
 * A tiny, safe expression language for extension kits: numbers, named variables, + - * / %, parentheses,
 * comparisons, `a ? b : c`, and a few math functions. It never runs JavaScript, so a package can describe
 * geometry without being able to do anything else.
 */
export type Vars = Record<string, number>
type Node =
  | { k: 'n'; v: number }
  | { k: 'v'; name: string }
  | { k: 'u'; op: '-' | '!'; a: Node }
  | { k: 'b'; op: string; a: Node; b: Node }
  | { k: 'c'; name: string; args: Node[] }
  | { k: 't'; c: Node; a: Node; b: Node }
const FUNCS: Record<string, { n: number | [number, number]; f: (...a: number[]) => number }> = {
  min: { n: [2, 4], f: Math.min }, max: { n: [2, 4], f: Math.max }, abs: { n: 1, f: Math.abs }, floor: { n: 1, f: Math.floor },
  ceil: { n: 1, f: Math.ceil }, round: { n: 1, f: Math.round }, sqrt: { n: 1, f: (a) => Math.sqrt(Math.max(0, a)) }, sin: { n: 1, f: Math.sin }, cos: { n: 1, f: Math.cos },
  pow: { n: 2, f: (a, b) => Math.pow(a, Math.max(-8, Math.min(8, b))) }, clamp: { n: 3, f: (a, lo, hi) => Math.max(lo, Math.min(hi, a)) },
}
export const EXPR_CONSTANTS: Vars = { pi: Math.PI }
const MAX_LEN = 240, MAX_DEPTH = 24, MAX_NODES = 160
const TOKEN = /\s*(?:(\d+\.?\d*|\.\d+)|([A-Za-z_][A-Za-z0-9_]*)|(<=|>=|==|!=|&&|\|\||[-+*/%(),?:<>!]))/y
function tokenize(src: string) {
  const out: { t: 'n' | 'i' | 'o'; v: string }[] = []
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < src.length) {
    const rest = src.slice(TOKEN.lastIndex)
    if (/^\s*$/.test(rest)) break
    const m = TOKEN.exec(src)
    if (!m) throw new Error(`Unexpected character near "${rest.trim().slice(0, 8)}"`)
    out.push(m[1] !== undefined ? { t: 'n', v: m[1] } : m[2] !== undefined ? { t: 'i', v: m[2] } : { t: 'o', v: m[3] })
  }
  return out
}
function parse(src: string): Node {
  if (src.length > MAX_LEN) throw new Error('Expression is too long')
  const toks = tokenize(src)
  let i = 0, nodes = 0
  const peek = () => toks[i], take = () => toks[i++]
  const isOp = (v: string) => peek()?.t === 'o' && peek().v === v
  const need = (v: string) => { if (!isOp(v)) throw new Error(`Expected "${v}"`); i++ }
  const count = () => { if (++nodes > MAX_NODES) throw new Error('Expression is too complex') }
  const level = (depth: number, ops: string[][], idx: number): Node => {
    if (depth > MAX_DEPTH) throw new Error('Expression is nested too deeply')
    if (idx >= ops.length) return unary(depth)
    let a = level(depth, ops, idx + 1)
    while (peek()?.t === 'o' && ops[idx].includes(peek().v)) { const op = take().v; const b = level(depth, ops, idx + 1); count(); a = { k: 'b', op, a, b } }
    return a
  }
  const BIN = [['||'], ['&&'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']]
  const ternary = (depth: number): Node => {
    if (depth > MAX_DEPTH) throw new Error('Expression is nested too deeply')
    const c = level(depth, BIN, 0)
    if (isOp('?')) { i++; const a = ternary(depth + 1); need(':'); const b = ternary(depth + 1); count(); return { k: 't', c, a, b } }
    return c
  }
  const unary = (depth: number): Node => {
    if (isOp('-') || isOp('!')) { const op = take().v as '-' | '!'; count(); return { k: 'u', op, a: unary(depth + 1) } }
    return primary(depth)
  }
  const primary = (depth: number): Node => {
    const t = take()
    if (!t) throw new Error('Expression ended too early')
    count()
    if (t.t === 'n') return { k: 'n', v: Number(t.v) }
    if (t.t === 'i') {
      if (isOp('(')) {
        i++
        const f = FUNCS[t.v]
        if (!f) throw new Error(`Unknown function ${t.v}`)
        const args: Node[] = []
        if (!isOp(')')) { do { args.push(ternary(depth + 1)) } while (isOp(',') && ++i) }
        need(')')
        const [lo, hi] = Array.isArray(f.n) ? f.n : [f.n, f.n]
        if (args.length < lo || args.length > hi) throw new Error(`${t.v} takes ${lo === hi ? lo : `${lo} to ${hi}`} arguments`)
        return { k: 'c', name: t.v, args }
      }
      return { k: 'v', name: t.v }
    }
    if (t.v === '(') { const e = ternary(depth + 1); need(')'); return e }
    throw new Error(`Unexpected "${t.v}"`)
  }
  const tree = ternary(0)
  if (i < toks.length) throw new Error(`Unexpected "${toks[i].v}"`)
  return tree
}
function names(n: Node, out: Set<string>) {
  if (n.k === 'v') out.add(n.name)
  else if (n.k === 'u') names(n.a, out)
  else if (n.k === 'b') { names(n.a, out); names(n.b, out) }
  else if (n.k === 'c') n.args.forEach((a) => names(a, out))
  else if (n.k === 't') { names(n.c, out); names(n.a, out); names(n.b, out) }
}
function run(n: Node, v: Vars): number {
  switch (n.k) {
    case 'n': return n.v
    case 'v': { const x = v[n.name] ?? EXPR_CONSTANTS[n.name]; return Number.isFinite(x) ? x : 0 }
    case 'u': return n.op === '-' ? -run(n.a, v) : run(n.a, v) ? 0 : 1
    case 'c': return FUNCS[n.name].f(...n.args.map((a) => run(a, v)))
    case 't': return run(n.c, v) ? run(n.a, v) : run(n.b, v)
    case 'b': {
      const a = run(n.a, v), b = run(n.b, v)
      switch (n.op) {
        case '+': return a + b
        case '-': return a - b
        case '*': return a * b
        case '/': return b === 0 ? 0 : a / b
        case '%': return b === 0 ? 0 : a % b
        case '<': return a < b ? 1 : 0
        case '>': return a > b ? 1 : 0
        case '<=': return a <= b ? 1 : 0
        case '>=': return a >= b ? 1 : 0
        case '==': return a === b ? 1 : 0
        case '!=': return a !== b ? 1 : 0
        case '&&': return a && b ? 1 : 0
        default: return a || b ? 1 : 0
      }
    }
  }
}
export interface Compiled { run: (vars: Vars) => number; names: string[] }
const cache = new Map<string, Compiled>()
/** Parses `src` (a number or an expression). Throws with a readable message when it is not valid. */
export function compileExpr(src: string | number): Compiled {
  if (typeof src === 'number') { if (!Number.isFinite(src)) throw new Error('Not a finite number'); return { run: () => src, names: [] } }
  const hit = cache.get(src)
  if (hit) return hit
  const tree = parse(src)
  const set = new Set<string>()
  names(tree, set)
  const c: Compiled = { run: (vars) => { const x = run(tree, vars); return Number.isFinite(x) ? x : 0 }, names: [...set].filter((x) => !(x in EXPR_CONSTANTS)) }
  if (cache.size > 2000) cache.clear()
  cache.set(src, c)
  return c
}
/** Checks an expression and that it only uses the allowed variable names. Returns an error text, or null. */
export function checkExpr(src: unknown, allowed: ReadonlySet<string>): string | null {
  if (typeof src !== 'number' && typeof src !== 'string') return 'must be a number or an expression'
  try {
    const c = compileExpr(src)
    const bad = c.names.find((n) => !allowed.has(n))
    return bad ? `uses an unknown name "${bad}"` : null
  } catch (e: any) { return e.message }
}
