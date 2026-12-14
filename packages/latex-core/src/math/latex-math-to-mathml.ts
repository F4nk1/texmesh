/**
 * Convertidor ligero y 100% offline de matemáticas LaTeX a W3C MathML Core (`<math>`),
 * utilizado tanto para la Previsualización Flotante de Ecuaciones en tiempo real
 * como para los widgets matemáticos en el modo `Visual Editor` de TeXMesh.
 */

const SYMBOLS: Readonly<Record<string, string>> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ϵ',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'ϑ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  varpi: 'ϖ',
  rho: 'ρ',
  varrho: 'ϱ',
  sigma: 'σ',
  varsigma: 'ς',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'ϕ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Upsilon: 'Υ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  forall: '∀',
  exists: '∃',
  nexists: '∄',
  emptyset: '∅',
  varnothing: '∅',
  in: '∈',
  notin: '∉',
  ni: '∋',
  subset: '⊂',
  subseteq: '⊆',
  supset: '⊃',
  supseteq: '⊇',
  cup: '∪',
  cap: '∩',
  bigcup: '⋃',
  bigcap: '⋂',
  oplus: '⊕',
  otimes: '⊗',
  odot: '⊙',
  pm: '±',
  mp: '∓',
  times: '×',
  div: '÷',
  cdot: '·',
  cdots: '⋯',
  ldots: '…',
  vdots: '⋮',
  ddots: '⋱',
  ast: '∗',
  star: '⋆',
  circ: '∘',
  bullet: '•',
  leq: '≤',
  le: '≤',
  geq: '≥',
  ge: '≥',
  neq: '≠',
  ne: '≠',
  approx: '≈',
  sim: '∼',
  simeq: '≃',
  cong: '≅',
  equiv: '≡',
  propto: '∝',
  ll: '≪',
  gg: '≫',
  perp: '⊥',
  parallel: '∥',
  mid: '∣',
  nmid: '∤',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  leftrightarrow: '↔',
  Rightarrow: '⇒',
  Leftarrow: '⇐',
  Leftrightarrow: '⇔',
  iff: '⟺',
  implies: '⟹',
  mapsto: '↦',
  longmapsto: '⟼',
  longrightarrow: '⟶',
  uparrow: '↑',
  downarrow: '↓',
  sum: '∑',
  prod: '∏',
  coprod: '∐',
  int: '∫',
  iint: '∬',
  iiint: '∭',
  oint: '∮',
  ell: 'ℓ',
  hbar: 'ℏ',
  Re: 'ℜ',
  Im: 'ℑ',
  aleph: 'ℵ',
  wp: '℘',
  angle: '∠',
  triangle: '△',
  neg: '¬',
  lnot: '¬',
  land: '∧',
  lor: '∨',
  langle: '⟨',
  rangle: '⟩',
  lceil: '⌈',
  rceil: '⌉',
  lfloor: '⌊',
  rfloor: '⌋',
  quad: '\u2003',
  qquad: '\u2003\u2003',
};

const FUNCTION_NAMES = new Set([
  'sin',
  'cos',
  'tan',
  'cot',
  'sec',
  'csc',
  'arcsin',
  'arccos',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
  'log',
  'ln',
  'lg',
  'exp',
  'lim',
  'limsup',
  'liminf',
  'sup',
  'inf',
  'max',
  'min',
  'arg',
  'det',
  'dim',
  'gcd',
  'hom',
  'ker',
  'Pr',
  'deg',
  'mod',
]);

const BIG_UNDEROVER_OPS = new Set(['∑', '∏', '∐', '⋃', '⋂', 'lim', 'max', 'min', 'sup', 'inf']);

const ACCENTS: Readonly<Record<string, string>> = {
  hat: '^',
  widehat: '^',
  bar: '¯',
  overline: '¯',
  vec: '→',
  overrightarrow: '→',
  tilde: '~',
  widetilde: '~',
  dot: '˙',
  ddot: '¨',
  check: 'ˇ',
  breve: '˘',
};

const BLACKBOARD_BOLD: Readonly<Record<string, string>> = {
  C: 'ℂ',
  H: 'ℍ',
  N: 'ℕ',
  P: 'ℙ',
  Q: 'ℚ',
  R: 'ℝ',
  Z: 'ℤ',
  E: '𝔼',
  F: '𝔽',
  K: '𝕂',
  '1': '𝟙',
};

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

interface ParserCursor {
  src: string;
  pos: number;
}

function skipWs(c: ParserCursor): void {
  while (c.pos < c.src.length && /\s/.test(c.src[c.pos]!)) c.pos++;
}

function parseGroupOrAtom(c: ParserCursor): { mml: string; rawOp?: string } {
  skipWs(c);
  if (c.pos >= c.src.length) return { mml: '<mrow></mrow>' };

  const ch = c.src[c.pos]!;
  if (ch === '{') {
    c.pos++;
    const inner = parseExpression(c, '}');
    if (c.src[c.pos] === '}') c.pos++;
    return { mml: `<mrow>${inner}</mrow>` };
  }

  return parseSingleAtom(c);
}

function readRawBraceArg(c: ParserCursor): string {
  skipWs(c);
  if (c.src[c.pos] !== '{') {
    const ch = c.src[c.pos] ?? '';
    c.pos++;
    return ch;
  }
  c.pos++;
  let depth = 1;
  const start = c.pos;
  while (c.pos < c.src.length && depth > 0) {
    if (c.src[c.pos] === '\\') {
      c.pos += 2;
      continue;
    }
    if (c.src[c.pos] === '{') depth++;
    else if (c.src[c.pos] === '}') depth--;
    c.pos++;
  }
  return c.src.slice(start, Math.max(start, c.pos - 1));
}

function readOptionalBracket(c: ParserCursor): string | null {
  skipWs(c);
  if (c.src[c.pos] !== '[') return null;
  c.pos++;
  const start = c.pos;
  let depth = 1;
  while (c.pos < c.src.length && depth > 0) {
    if (c.src[c.pos] === '[') depth++;
    else if (c.src[c.pos] === ']') depth--;
    c.pos++;
  }
  return c.src.slice(start, Math.max(start, c.pos - 1));
}

function renderMatrixEnv(envName: string, body: string): string {
  const rows = body
    .split(/\\\\/)
    .map((r) => r.trim())
    .filter((r) => r.length > 0);
  const trs = rows
    .map((row) => {
      const cells = row.split('&').map((cell) => {
        const sub: ParserCursor = { src: cell.trim(), pos: 0 };
        return `<mtd>${parseExpression(sub)}</mtd>`;
      });
      return `<mtr>${cells.join('')}</mtr>`;
    })
    .join('');

  const table = `<mtable>${trs}</mtable>`;
  switch (envName.replace(/\*$/, '')) {
    case 'pmatrix':
      return `<mrow><mo>(</mo>${table}<mo>)</mo></mrow>`;
    case 'bmatrix':
      return `<mrow><mo>[</mo>${table}<mo>]</mo></mrow>`;
    case 'Bmatrix':
      return `<mrow><mo>{</mo>${table}<mo>}</mo></mrow>`;
    case 'vmatrix':
      return `<mrow><mo>|</mo>${table}<mo>|</mo></mrow>`;
    case 'Vmatrix':
      return `<mrow><mo>‖</mo>${table}<mo>‖</mo></mrow>`;
    case 'cases':
    case 'dcases':
      return `<mrow><mo>{</mo>${table}</mrow>`;
    default:
      return table;
  }
}

function parseSingleAtom(c: ParserCursor): { mml: string; rawOp?: string } {
  skipWs(c);
  if (c.pos >= c.src.length) return { mml: '' };
  const ch = c.src[c.pos]!;

  if (ch === '\\') {
    c.pos++;
    if (c.pos >= c.src.length) return { mml: '' };
    const n0 = c.src[c.pos]!;
    if (!/[a-zA-Z]/.test(n0)) {
      c.pos++;
      if (n0 === ',' || n0 === ';' || n0 === ':' || n0 === ' ') return { mml: '<mspace width="0.22em"/>' };
      if (n0 === '!') return { mml: '' };
      if (n0 === '{' || n0 === '}' || n0 === '|' || n0 === '%' || n0 === '$' || n0 === '&' || n0 === '_') {
        return { mml: `<mo>${escapeXml(n0 === '|' ? '‖' : n0)}</mo>` };
      }
      return { mml: `<mo>${escapeXml(n0)}</mo>` };
    }

    const start = c.pos;
    while (c.pos < c.src.length && /[a-zA-Z]/.test(c.src[c.pos]!)) c.pos++;
    const cmd = c.src.slice(start, c.pos);

    if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac' || cmd === 'cfrac') {
      const num = parseGroupOrAtom(c).mml;
      const den = parseGroupOrAtom(c).mml;
      return { mml: `<mfrac>${num}${den}</mfrac>` };
    }

    if (cmd === 'binom' || cmd === 'dbinom' || cmd === 'tbinom') {
      const top = parseGroupOrAtom(c).mml;
      const bot = parseGroupOrAtom(c).mml;
      return {
        mml: `<mrow><mo>(</mo><mfrac linethickness="0">${top}${bot}</mfrac><mo>)</mo></mrow>`,
      };
    }

    if (cmd === 'sqrt') {
      const deg = readOptionalBracket(c);
      const rad = parseGroupOrAtom(c).mml;
      if (deg) {
        const sub: ParserCursor = { src: deg, pos: 0 };
        return { mml: `<mroot>${rad}<mrow>${parseExpression(sub)}</mrow></mroot>` };
      }
      return { mml: `<msqrt>${rad}</msqrt>` };
    }

    if (cmd in ACCENTS) {
      const base = parseGroupOrAtom(c).mml;
      return { mml: `<mover accent="true">${base}<mo>${escapeXml(ACCENTS[cmd]!)}</mo></mover>` };
    }

    if (cmd === 'underline') {
      const base = parseGroupOrAtom(c).mml;
      return { mml: `<munder>${base}<mo>_</mo></munder>` };
    }

    if (cmd === 'text' || cmd === 'textrm' || cmd === 'textbf' || cmd === 'textit' || cmd === 'mbox') {
      const txt = readRawBraceArg(c);
      return { mml: `<mtext>${escapeXml(txt)}</mtext>` };
    }

    if (cmd === 'mathbb') {
      const txt = readRawBraceArg(c).trim();
      const mapped = [...txt].map((k) => BLACKBOARD_BOLD[k] ?? k).join('');
      return { mml: `<mi>${escapeXml(mapped)}</mi>` };
    }

    if (cmd === 'mathbf' || cmd === 'boldsymbol' || cmd === 'bm') {
      const txt = readRawBraceArg(c);
      const sub: ParserCursor = { src: txt, pos: 0 };
      return { mml: `<mstyle mathvariant="bold">${parseExpression(sub)}</mstyle>` };
    }

    if (cmd === 'mathrm' || cmd === 'operatorname') {
      const txt = readRawBraceArg(c);
      return { mml: `<mi mathvariant="normal">${escapeXml(txt)}</mi>`, rawOp: txt };
    }

    if (cmd === 'mathcal') {
      const txt = readRawBraceArg(c);
      return { mml: `<mi mathvariant="script">${escapeXml(txt)}</mi>` };
    }

    if (cmd === 'left' || cmd === 'right' || cmd === 'bigl' || cmd === 'bigr' || cmd === 'Bigl' || cmd === 'Bigr') {
      skipWs(c);
      if (c.src[c.pos] === '.') {
        c.pos++;
        return { mml: '' };
      }
      if (c.src[c.pos] === '\\') {
        c.pos++;
        const nextSymStart = c.pos;
        if (/[a-zA-Z]/.test(c.src[c.pos] ?? '')) {
          while (c.pos < c.src.length && /[a-zA-Z]/.test(c.src[c.pos]!)) c.pos++;
          const symName = c.src.slice(nextSymStart, c.pos);
          return { mml: `<mo stretchy="true">${escapeXml(SYMBOLS[symName] ?? symName)}</mo>` };
        }
        const esc = c.src[c.pos] ?? '';
        c.pos++;
        return { mml: `<mo stretchy="true">${escapeXml(esc)}</mo>` };
      }
      const d = c.src[c.pos] ?? '';
      c.pos++;
      return { mml: `<mo stretchy="true">${escapeXml(d)}</mo>` };
    }

    if (cmd === 'begin') {
      const envName = readRawBraceArg(c).trim();
      const endMarker = `\\end{${envName}}`;
      const endIdx = c.src.indexOf(endMarker, c.pos);
      const body =
        endIdx !== -1 ? c.src.slice(c.pos, endIdx) : c.src.slice(c.pos);
      c.pos = endIdx !== -1 ? endIdx + endMarker.length : c.src.length;
      if (cmd && (envName === 'label' || envName === 'tag')) return { mml: '' };
      return { mml: renderMatrixEnv(envName, body) };
    }

    if (cmd === 'label' || cmd === 'nonumber' || cmd === 'notag') {
      if (cmd === 'label') readRawBraceArg(c);
      return { mml: '' };
    }

    if (cmd === 'tag') {
      const t = readRawBraceArg(c);
      return { mml: `<mtext>(${escapeXml(t)})</mtext>` };
    }

    if (FUNCTION_NAMES.has(cmd)) {
      return { mml: `<mi mathvariant="normal">${escapeXml(cmd)}</mi>`, rawOp: cmd };
    }

    if (cmd in SYMBOLS) {
      const sym = SYMBOLS[cmd]!;
      const isAlphaGreek = /^[α-ωΑ-Ωℓℏℵ]$/.test(sym);
      return {
        mml: isAlphaGreek ? `<mi>${sym}</mi>` : `<mo>${escapeXml(sym)}</mo>`,
        rawOp: sym,
      };
    }

    return { mml: `<mi>\\${escapeXml(cmd)}</mi>` };
  }

  // Número
  if (/[0-9]/.test(ch)) {
    const start = c.pos;
    while (c.pos < c.src.length && /[0-9.]/.test(c.src[c.pos]!)) c.pos++;
    return { mml: `<mn>${escapeXml(c.src.slice(start, c.pos))}</mn>` };
  }

  // Identificador de 1 letra
  if (/[a-zA-Z]/.test(ch)) {
    c.pos++;
    return { mml: `<mi>${escapeXml(ch)}</mi>` };
  }

  c.pos++;
  if (ch === '-') return { mml: '<mo>−</mo>' };
  if (ch === "'") return { mml: '<mo>′</mo>' };
  return { mml: `<mo>${escapeXml(ch)}</mo>` };
}

function parseExpression(c: ParserCursor, stopChar?: string): string {
  const parts: string[] = [];
  while (c.pos < c.src.length) {
    skipWs(c);
    if (c.pos >= c.src.length) break;
    if (stopChar && c.src[c.pos] === stopChar) break;

    const baseObj = parseGroupOrAtom(c);
    if (!baseObj.mml && c.pos >= c.src.length) break;

    let sub: string | null = null;
    let sup: string | null = null;

    for (let k = 0; k < 2; k++) {
      skipWs(c);
      if (c.src[c.pos] === '_' && sub === null) {
        c.pos++;
        sub = parseGroupOrAtom(c).mml;
      } else if (c.src[c.pos] === '^' && sup === null) {
        c.pos++;
        sup = parseGroupOrAtom(c).mml;
      }
    }

    const useUnderOver = Boolean(baseObj.rawOp && BIG_UNDEROVER_OPS.has(baseObj.rawOp));
    if (sub && sup) {
      parts.push(
        useUnderOver
          ? `<munderover>${baseObj.mml}${sub}${sup}</munderover>`
          : `<msubsup>${baseObj.mml}${sub}${sup}</msubsup>`
      );
    } else if (sub) {
      parts.push(
        useUnderOver ? `<munder>${baseObj.mml}${sub}</munder>` : `<msub>${baseObj.mml}${sub}</msub>`
      );
    } else if (sup) {
      parts.push(
        useUnderOver ? `<mover>${baseObj.mml}${sup}</mover>` : `<msup>${baseObj.mml}${sup}</msup>`
      );
    } else if (baseObj.mml) {
      parts.push(baseObj.mml);
    }
  }
  return parts.join('');
}

export function stripMathDelimiters(rawLatex: string): { body: string; display: boolean } {
  const trimmed = rawLatex.trim();
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4) {
    return { body: trimmed.slice(2, -2).trim(), display: true };
  }
  if (trimmed.startsWith('\\[') && trimmed.endsWith('\\]') && trimmed.length >= 4) {
    return { body: trimmed.slice(2, -2).trim(), display: true };
  }
  if (trimmed.startsWith('\\(') && trimmed.endsWith('\\)') && trimmed.length >= 4) {
    return { body: trimmed.slice(2, -2).trim(), display: false };
  }
  if (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length >= 2) {
    return { body: trimmed.slice(1, -1).trim(), display: false };
  }
  const envMatch = trimmed.match(/^\\begin\{([a-zA-Z*]+)\}([\s\S]*?)\\end\{\1\}$/);
  if (envMatch) {
    const envName = envMatch[1]!;
    const body = envMatch[2]!.trim();
    if (/^(align|alignat|flalign|gather|eqnarray|multline|split)\*?$/.test(envName)) {
      return { body: `\\begin{${envName}}${body}\\end{${envName}}`, display: true };
    }
    return { body, display: true };
  }
  return { body: trimmed, display: true };
}

export function renderLatexMathToMathML(rawLatex: string, forceDisplay?: boolean): string {
  const { body, display } = stripMathDelimiters(rawLatex);
  const isDisplay = forceDisplay ?? display;
  if (!body) return '';
  const cleanedBody = body.replace(/%.*$/gm, '').trim();
  const cursor: ParserCursor = { src: cleanedBody, pos: 0 };
  const inner = parseExpression(cursor);
  return `<math xmlns="http://www.w3.org/1998/Math/MathML" display="${
    isDisplay ? 'block' : 'inline'
  }"><mrow>${inner}</mrow></math>`;
}

/**
 * Encuentra si el cursor (`offset`) en un documento LaTeX se encuentra dentro de una expresión
 * matemática (`$...$`, `$$...$$`, `\(...\)`, `\[...\]` o entornos `equation`/`align`/`gather`).
 */
export function findMathExpressionAtOffset(
  source: string,
  offset: number
): { from: number; to: number; latex: string; display: boolean } | null {
  // 1. Buscar entornos matemáticos explícitos
  const envRe =
    /\\begin\{(equation\*?|align\*?|gather\*?|multline\*?|eqnarray\*?|displaymath\*?)\}[\s\S]*?\\end\{\1\}/g;
  let m: RegExpExecArray | null;
  while ((m = envRe.exec(source)) !== null) {
    if (offset >= m.index && offset <= m.index + m[0].length) {
      return {
        from: m.index,
        to: m.index + m[0].length,
        latex: m[0],
        display: true,
      };
    }
  }

  // 2. Buscar \[ ... \] y \( ... \)
  const bracketRe = /\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g;
  while ((m = bracketRe.exec(source)) !== null) {
    if (offset >= m.index && offset <= m.index + m[0].length) {
      return {
        from: m.index,
        to: m.index + m[0].length,
        latex: m[0],
        display: m[0].startsWith('\\['),
      };
    }
  }

  // 3. Buscar $$ ... $$ y $ ... $
  const dollarRe = /\$\$[\s\S]+?\$\$|(?<!\\)\$(?!\$)([^\n$]|\\\$)+?(?<!\\)\$/g;
  while ((m = dollarRe.exec(source)) !== null) {
    if (offset >= m.index && offset <= m.index + m[0].length) {
      return {
        from: m.index,
        to: m.index + m[0].length,
        latex: m[0],
        display: m[0].startsWith('$$'),
      };
    }
  }

  return null;
}
