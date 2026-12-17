// Throwaway generator: parses libvirt's rpcgen .x files and emits TypeScript
// types, XDR encoders/decoders and a typed procedure table.
// Usage: node gen.ts <remote_protocol.x> <out.ts>
import { readFileSync, writeFileSync } from 'node:fs';

// ---------- lexer ----------
type Tok = { t: 'id' | 'num' | 'punct' | 'comment'; v: string };

function lex(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '%' && (i === 0 || src[i - 1] === '\n')) {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (/\s/.test(c)) { i++; continue; }
    if (src.startsWith('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      toks.push({ t: 'comment', v: src.slice(i, end + 2) });
      i = end + 2;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j]!)) j++;
      toks.push({ t: 'id', v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (/[0-9-]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[0-9a-fA-Fx]/.test(src[j]!)) j++;
      toks.push({ t: 'num', v: src.slice(i, j) });
      i = j;
      continue;
    }
    toks.push({ t: 'punct', v: c });
    i++;
  }
  return toks;
}

// ---------- AST ----------
type Prim = 'int' | 'uint' | 'hyper' | 'uhyper' | 'double' | 'float' | 'bool';
type TypeSpec =
  | { k: 'prim'; p: Prim }
  | { k: 'string' }
  | { k: 'opaque' }
  | { k: 'named'; name: string };
type Decl = {
  name: string;
  type: TypeSpec;
  fixed?: string; // [n]
  vmax?: string | null; // <n> (null = unbounded)
  optional?: boolean; // *
};
type Def =
  | { k: 'const'; name: string; value: string }
  | { k: 'typedef'; decl: Decl }
  | { k: 'enum'; name: string; values: { name: string; value: string; comment?: string }[] }
  | { k: 'struct'; name: string; members: Decl[] }
  | { k: 'union'; name: string; discr: Decl; cases: { values: string[]; decl: Decl | null }[] };

class Parser {
  private i = 0;
  private lastComment: string | undefined;
  private readonly toks: Tok[];
  constructor(toks: Tok[]) { this.toks = toks; }

  private peek(): Tok | undefined {
    while (this.toks[this.i]?.t === 'comment') this.lastComment = this.toks[this.i++]!.v;
    return this.toks[this.i];
  }
  private next(): Tok {
    const t = this.peek();
    if (!t) throw new Error('unexpected EOF');
    this.i++;
    return t;
  }
  private expect(v: string): void {
    const t = this.next();
    if (t.v !== v) throw new Error(`expected ${v}, got ${t.v} near token ${this.i}`);
  }
  private accept(v: string): boolean {
    if (this.peek()?.v === v) { this.i++; return true; }
    return false;
  }

  parse(): Def[] {
    const defs: Def[] = [];
    while (this.peek()) defs.push(this.def());
    return defs;
  }

  private def(): Def {
    const kw = this.next().v;
    if (kw === 'const') {
      const name = this.next().v;
      this.expect('=');
      const value = this.next().v;
      this.expect(';');
      return { k: 'const', name, value };
    }
    if (kw === 'typedef') {
      const decl = this.decl();
      this.expect(';');
      return { k: 'typedef', decl };
    }
    if (kw === 'enum') {
      const name = this.next().v;
      const values = this.enumBody();
      this.expect(';');
      return { k: 'enum', name, values };
    }
    if (kw === 'struct') {
      const name = this.next().v;
      const members = this.structBody();
      this.expect(';');
      return { k: 'struct', name, members };
    }
    if (kw === 'union') {
      const name = this.next().v;
      this.expect('switch');
      this.expect('(');
      const discr = this.decl();
      this.expect(')');
      this.expect('{');
      const cases: { values: string[]; decl: Decl | null }[] = [];
      while (!this.accept('}')) {
        const values: string[] = [];
        while (this.accept('case')) {
          values.push(this.next().v);
          this.expect(':');
        }
        if (this.accept('default')) { this.expect(':'); values.push('default'); }
        const decl = this.accept('void') ? null : this.decl();
        this.expect(';');
        cases.push({ values, decl });
      }
      this.expect(';');
      return { k: 'union', name, discr, cases };
    }
    throw new Error(`unknown definition ${kw}`);
  }

  private enumBody(): { name: string; value: string; comment?: string }[] {
    this.expect('{');
    const values: { name: string; value: string; comment?: string }[] = [];
    do {
      this.lastComment = undefined;
      if (this.peek()?.v === '}') break;
      const comment = this.lastComment;
      const name = this.next().v;
      this.expect('=');
      const value = this.next().v;
      values.push({ name, value, comment });
    } while (this.accept(','));
    this.expect('}');
    return values;
  }

  private structBody(): Decl[] {
    this.expect('{');
    const members: Decl[] = [];
    while (!this.accept('}')) {
      members.push(this.decl());
      this.expect(';');
    }
    return members;
  }

  private typeSpec(): TypeSpec {
    const t = this.next().v;
    switch (t) {
      case 'unsigned': {
        const n = this.peek()?.v;
        if (n === 'hyper') { this.i++; return { k: 'prim', p: 'uhyper' }; }
        if (n === 'int' || n === 'char' || n === 'short') this.i++;
        return { k: 'prim', p: 'uint' }; // rpcgen encodes char/short as 4 bytes
      }
      case 'int': case 'char': case 'short': return { k: 'prim', p: 'int' };
      case 'hyper': return { k: 'prim', p: 'hyper' };
      case 'double': return { k: 'prim', p: 'double' };
      case 'float': return { k: 'prim', p: 'float' };
      case 'bool': return { k: 'prim', p: 'bool' };
      case 'string': return { k: 'string' };
      case 'opaque': return { k: 'opaque' };
      case 'struct': return { k: 'named', name: this.next().v }; // "struct foo x;" form
      default: return { k: 'named', name: t };
    }
  }

  private decl(): Decl {
    const type = this.typeSpec();
    const optional = this.accept('*');
    const name = this.next().v;
    const d: Decl = { name, type };
    if (optional) d.optional = true;
    if (this.accept('[')) {
      d.fixed = this.next().v;
      this.expect(']');
    } else if (this.accept('<')) {
      d.vmax = this.peek()?.v === '>' ? null : this.next().v;
      this.expect('>');
    }
    return d;
  }
}

// ---------- names ----------
const camel = (s: string): string => s.toLowerCase().replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const pascal = (s: string): string => { const c = camel(s); return c[0]!.toUpperCase() + c.slice(1); };
const RESERVED = new Set<string>();
const field = (s: string): string => { const c = s.includes("_") ? camel(s) : s; return RESERVED.has(c) ? `${c}_` : c; };

// Constants libvirt takes from its C headers rather than the .x file.
const EXTERNAL: Record<string, number> = {
  VIR_UUID_BUFLEN: 16,
  VIR_SECURITY_MODEL_BUFLEN: 257,
  VIR_SECURITY_LABEL_BUFLEN: 4097,
  VIR_SECURITY_DOI_BUFLEN: 257,
  VIR_TYPED_PARAM_INT: 1,
  VIR_TYPED_PARAM_UINT: 2,
  VIR_TYPED_PARAM_LLONG: 3,
  VIR_TYPED_PARAM_ULLONG: 4,
  VIR_TYPED_PARAM_DOUBLE: 5,
  VIR_TYPED_PARAM_BOOLEAN: 6,
  VIR_TYPED_PARAM_STRING: 7,
};

// ---------- emitter ----------
function generate(srcs: string[], prefix: string): string {
  const defs = srcs.flatMap((s) => new Parser(lex(s)).parse());
  const consts = new Map<string, number>(Object.entries(EXTERNAL));
  const typedefs = new Map<string, Decl>();
  const enums = new Set<string>();
  const structs = new Map<string, Decl[]>();
  for (const d of defs) {
    if (d.k === 'const') consts.set(d.name, value(d.value));
    if (d.k === 'enum') {
      enums.add(d.name);
      for (const v of d.values) consts.set(v.name, value(v.value));
    }
    if (d.k === 'typedef') typedefs.set(d.decl.name, d.decl);
    if (d.k === 'struct') structs.set(d.name, d.members);
  }
  function value(v: string): number {
    if (/^-?(0x[0-9a-f]+|\d+)$/i.test(v)) return Number(v);
    const c = consts.get(v);
    if (c === undefined) throw new Error(`unknown constant ${v}`);
    return c;
  }
  const typeName = (n: string): string => pascal(n.replace(/^remote_/, ''));

  function baseTs(t: TypeSpec): string {
    switch (t.k) {
      case 'prim': return t.p === 'hyper' || t.p === 'uhyper' ? 'bigint' : t.p === 'bool' ? 'boolean' : 'number';
      case 'string': return 'string';
      case 'opaque': return 'Uint8Array';
      case 'named': return enums.has(t.name) ? 'number' : typeName(t.name);
    }
  }
  function declTs(d: Decl): string {
    let ts = baseTs(d.type);
    const scalarBytes = d.type.k === 'string' || d.type.k === 'opaque';
    if (!scalarBytes && (d.fixed !== undefined || d.vmax !== undefined)) ts = `${ts}[]`;
    if (d.optional) ts = `${ts} | null`;
    return ts;
  }
  const max = (m: string | null | undefined): string => (m == null ? '0xffffffff' : String(value(m)));

  function encBase(t: TypeSpec, v: string): string {
    switch (t.k) {
      case 'prim': return `w.${t.p}(${v})`;
      case 'string': return `w.string(${v}, 0xffffffff)`;
      case 'opaque': return `w.opaque(${v}, 0xffffffff)`;
      case 'named': return enums.has(t.name) ? `w.int(${v})` : `enc${typeName(t.name)}(w, ${v})`;
    }
  }
  function decBase(t: TypeSpec): string {
    switch (t.k) {
      case 'prim': return `r.${t.p}()`;
      case 'string': return `r.string(0xffffffff)`;
      case 'opaque': return `r.opaque(0xffffffff)`;
      case 'named': return enums.has(t.name) ? `r.int()` : `dec${typeName(t.name)}(r)`;
    }
  }
  function encDecl(d: Decl, v: string): string {
    let inner: string;
    if (d.type.k === 'string') inner = `w.string(${v}, ${max(d.vmax)})`;
    else if (d.type.k === 'opaque') inner = d.fixed !== undefined ? `w.fixedOpaque(${v}, ${value(d.fixed)})` : `w.opaque(${v}, ${max(d.vmax)})`;
    else if (d.fixed !== undefined) inner = `{ if (${v}.length !== ${value(d.fixed)}) throw new XdrError('${d.name}: fixed array'); for (const e of ${v}) ${encBase(d.type, 'e')}; }`;
    else if (d.vmax !== undefined) inner = `{ if (${v}.length > ${max(d.vmax)}) throw new XdrError('${d.name}: too long'); w.uint(${v}.length); for (const e of ${v}) ${encBase(d.type, 'e')}; }`;
    else inner = encBase(d.type, v);
    if (d.optional) return `if (${v} === null) w.bool(false); else { w.bool(true); ${inner}; }`;
    return `${inner};`;
  }
  function decDecl(d: Decl): string {
    let inner: string;
    if (d.type.k === 'string') inner = `r.string(${max(d.vmax)})`;
    else if (d.type.k === 'opaque') inner = d.fixed !== undefined ? `r.fixedOpaque(${value(d.fixed)})` : `r.opaque(${max(d.vmax)})`;
    else if (d.fixed !== undefined) inner = `Array.from({ length: ${value(d.fixed)} }, () => ${decBase(d.type)})`;
    else if (d.vmax !== undefined) inner = `Array.from({ length: r.arrayLength(${max(d.vmax)}) }, () => ${decBase(d.type)})`;
    else inner = decBase(d.type);
    return d.optional ? `(r.bool() ? ${inner} : null)` : inner;
  }

  const out: string[] = [
    '// Generated from libvirt .x files by gen.ts. Do not edit.',
    "import { XdrError, type XdrReader, type XdrWriter } from '../xdr.ts';",
    '',
  ];
  for (const d of defs) {
    if (d.k === 'const') out.push(`export const ${d.name} = ${value(d.value)};`);
    else if (d.k === 'enum') {
      out.push(`export const ${pascal(d.name)} = {`);
      for (const v of d.values) out.push(`  ${v.name}: ${value(v.value)},`);
      out.push('} as const;');
    } else if (d.k === 'typedef') {
      const n = typeName(d.decl.name);
      out.push(`export type ${n} = ${declTs(d.decl)};`);
      out.push(`export function enc${n}(w: XdrWriter, v: ${n}): void { ${encDecl(d.decl, 'v')} }`);
      out.push(`export function dec${n}(r: XdrReader): ${n} { return ${decDecl(d.decl)}; }`);
    } else if (d.k === 'struct') {
      const n = typeName(d.name);
      out.push(`export interface ${n} {`);
      for (const m of d.members) out.push(`  ${field(m.name)}: ${declTs(m)};`);
      out.push('}');
      out.push(`export function enc${n}(w: XdrWriter, v: ${n}): void {`);
      for (const m of d.members) out.push(`  ${encDecl(m, `v.${field(m.name)}`)}`);
      out.push('}');
      out.push(`export function dec${n}(r: XdrReader): ${n} {`);
      out.push('  return {');
      for (const m of d.members) out.push(`    ${field(m.name)}: ${decDecl(m)},`);
      out.push('  };');
      out.push('}');
    } else if (d.k === 'union') {
      const n = typeName(d.name);
      const arms = d.cases.flatMap((c) => c.values.filter((x) => x !== 'default').map((x) => ({ x: value(x), decl: c.decl })));
      out.push(`export type ${n} = ${arms.map((a) => `{ type: ${a.x}; value: ${a.decl ? declTs(a.decl) : 'null'} }`).join(' | ')};`);
      out.push(`export function enc${n}(w: XdrWriter, v: ${n}): void {`);
      out.push('  w.int(v.type);');
      out.push('  switch (v.type) {');
      for (const a of arms) out.push(`    case ${a.x}: ${a.decl ? encDecl(a.decl, 'v.value') : ''} return;`);
      out.push(`    default: throw new XdrError('${d.name}: bad discriminant');`);
      out.push('  }');
      out.push('}');
      out.push(`export function dec${n}(r: XdrReader): ${n} {`);
      out.push('  const type = r.int();');
      out.push('  switch (type) {');
      for (const a of arms) out.push(`    case ${a.x}: return { type, value: ${a.decl ? decDecl(a.decl) : 'null'} };`);
      out.push(`    default: throw new XdrError(\`${d.name}: bad discriminant \${type}\`);`);
      out.push('  }');
      out.push('}');
    }
  }

  // Procedures: args/ret/msg structs follow libvirt's naming convention.
  const procEnum = defs.find((d): d is Extract<Def, { k: 'enum' }> => d.k === 'enum' && d.name === `${prefix}_procedure`);
  if (!procEnum) throw new Error('no procedure enum');
  out.push('');
  out.push('export interface ProcedureInfo { name: string; readStream: boolean; writeStream: boolean }');
  out.push('export const procedures: Record<number, ProcedureInfo> = {');
  const methods: string[] = [];
  const events: string[] = [];
  for (const p of procEnum.values) {
    const base = p.name.replace(`${prefix.toUpperCase()}_PROC_`, '').toLowerCase();
    const num = value(p.value);
    const readStream = /@readstream/.test(p.comment ?? '');
    const writeStream = /@writestream/.test(p.comment ?? '');
    out.push(`  ${num}: { name: '${camel(base)}', readStream: ${readStream}, writeStream: ${writeStream} },`);
    const args = structs.has(`${prefix}_${base}_args`) ? typeName(`${prefix}_${base}_args`) : null;
    const ret = structs.has(`${prefix}_${base}_ret`) ? typeName(`${prefix}_${base}_ret`) : null;
    const msg = structs.has(`${prefix}_${base}_msg`) ? typeName(`${prefix}_${base}_msg`) : null;
    if (msg) events.push(`  ${num}: { name: '${camel(base)}', decode: dec${msg} as (r: XdrReader) => unknown },`);
    if (msg && !args) continue;
    const argSig = args ? `args: ${args}, ` : '';
    const enc = args ? `(w) => enc${args}(w, args)` : 'null';
    const dec = ret ? `dec${ret}` : 'null';
    const retTs = ret ?? 'void';
    const stream = readStream || writeStream;
    const kind = readStream && writeStream ? 'duplex' : readStream ? 'read' : 'write';
    if (stream) {
      methods.push(`  ${camel(base)}(${argSig}opts?: CallOptions): Promise<{ ret: ${retTs}; stream: LibvirtStream }> {`);
      methods.push(`    return this.transport.callStream(${num}, ${enc}, ${dec}, '${kind}', opts) as Promise<{ ret: ${retTs}; stream: LibvirtStream }>;`);
    } else {
      methods.push(`  ${camel(base)}(${argSig}opts?: CallOptions): Promise<${retTs}> {`);
      methods.push(`    return this.transport.call(${num}, ${enc}, ${dec}, opts) as Promise<${retTs}>;`);
    }
    methods.push('  }');
  }
  out.push('};');
  out.push('');
  out.push('export const eventDecoders: Record<number, { name: string; decode: (r: XdrReader) => unknown }> = {');
  out.push(...events);
  out.push('};');
  out.push('');
  out.push('export type CallOptions = { signal?: AbortSignal };');
  out.push('export interface LibvirtStream { readonly kind: "read" | "write" | "duplex" }');
  out.push('export interface Transport {');
  out.push('  call(proc: number, enc: ((w: XdrWriter) => void) | null, dec: ((r: XdrReader) => unknown) | null, opts?: CallOptions): Promise<unknown>;');
  out.push('  callStream(proc: number, enc: ((w: XdrWriter) => void) | null, dec: ((r: XdrReader) => unknown) | null, kind: "read" | "write" | "duplex", opts?: CallOptions): Promise<{ ret: unknown; stream: LibvirtStream }>;');
  out.push('}');
  out.push('');
  out.push(`export class ${pascal(prefix)}Procedures {`);
  out.push('  private readonly transport: Transport;');
  out.push('  constructor(transport: Transport) { this.transport = transport; }');
  out.push(...methods);
  out.push('}');
  return out.join('\n') + '\n';
}

const [, , xfile, outfile] = process.argv;
if (!xfile || !outfile) throw new Error('usage: gen.ts <remote_protocol.x> <out.ts>');
const prefix = xfile.includes('qemu_protocol') ? 'qemu' : 'remote';
writeFileSync(outfile, generate([readFileSync(xfile, 'utf8')], prefix));
