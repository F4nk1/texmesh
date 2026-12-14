import { EditorView, keymap } from '@codemirror/view';
import { StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  cursorCharLeft,
  cursorCharRight,
  cursorLineDown,
  cursorLineEnd,
  cursorLineStart,
  cursorLineUp,
  cursorGroupLeft,
  cursorGroupRight,
  deleteCharForward,
  deleteLine,
  indentLess,
  indentMore,
} from '@codemirror/commands';
import { extractLatexOutline } from '@texmesh/latex-core';

export interface EditorCursorContext {
  line: number;
  col: number;
  isBold: boolean;
  isItalic: boolean;
  insideTabular: boolean;
  breadcrumbs: Array<{ title: string; line: number; level: number }>;
  linkedFileAtCursor: string | null;
}

/**
 * Inspects cursor position for active inline formatting, tabular environment,
 * breadcrumb section hierarchy, and `\input{...}` / `\include{...}` target.
 */
export function inspectCursorContext(view: EditorView): EditorCursorContext {
  const doc = view.state.doc;
  const text = doc.toString();
  const { from, to, head } = view.state.selection.main;
  const lineInfo = doc.lineAt(head);
  const line = lineInfo.number;
  const col = head - lineInfo.from + 1;

  const isBold = Boolean(findEnclosingCommand(text, from, to, ['textbf', 'bf']));
  const isItalic = Boolean(findEnclosingCommand(text, from, to, ['textit', 'emph', 'it']));
  const insideTabular = Boolean(findEnclosingTabular(text, head));

  // Breadcrumbs: build active hierarchy up to current line
  const outline = extractLatexOutline(text);
  const breadcrumbs: Array<{ title: string; line: number; level: number }> = [];
  for (const item of outline) {
    if (item.line > line) break;
    while (breadcrumbs.length > 0 && breadcrumbs[breadcrumbs.length - 1]!.level >= item.level) {
      breadcrumbs.pop();
    }
    breadcrumbs.push({ title: item.title, line: item.line, level: item.level });
  }

  // Detect \input{...} or \include{...} on current line
  let linkedFileAtCursor: string | null = null;
  const lineText = lineInfo.text;
  const inputMatch = lineText.match(/\\(?:input|include|subfile)\{([^}]+)\}/);
  if (inputMatch?.[1]) {
    const raw = inputMatch[1].trim();
    linkedFileAtCursor = raw.endsWith('.tex') ? raw : `${raw}.tex`;
  }

  return { line, col, isBold, isItalic, insideTabular, breadcrumbs, linkedFileAtCursor };
}

interface EnclosingCmdRange {
  outerFrom: number;
  outerTo: number;
  innerFrom: number;
  innerTo: number;
  cmdName: string;
}

/**
 * Finds whether `[selFrom, selTo]` is directly wrapped inside `\cmd{...}`
 * (balanced braces) so Bold/Italic can toggle & unwrap cleanly.
 */
export function findEnclosingCommand(
  text: string,
  selFrom: number,
  selTo: number,
  cmdNames: string[]
): EnclosingCmdRange | null {
  const searchStart = Math.max(0, selFrom - 400);
  const regex = new RegExp(`\\\\(${cmdNames.join('|')})\\{`, 'g');
  regex.lastIndex = searchStart;
  let m: RegExpExecArray | null;
  let best: EnclosingCmdRange | null = null;

  while ((m = regex.exec(text)) !== null) {
    const outerFrom = m.index;
    if (outerFrom > selFrom) break;
    const innerFrom = outerFrom + m[0].length;
    let depth = 1;
    let pos = innerFrom;
    while (pos < text.length && depth > 0) {
      if (text[pos] === '\\') {
        pos += 2;
        continue;
      }
      if (text[pos] === '{') depth++;
      else if (text[pos] === '}') depth--;
      if (depth > 0) pos++;
    }
    if (depth === 0) {
      const innerTo = pos;
      const outerTo = pos + 1;
      if (selFrom >= outerFrom && selTo <= outerTo) {
        best = {
          outerFrom,
          outerTo,
          innerFrom,
          innerTo,
          cmdName: m[1]!,
        };
      }
    }
  }
  return best;
}

/**
 * AST/brace-aware toggle for `\textbf{...}` or `\textit{...}`:
 * - If cursor/selection is already wrapped -> unwraps it cleanly.
 * - Otherwise wraps selection (or inserts `\cmd{}` with cursor inside).
 */
export function toggleInlineCommand(
  view: EditorView,
  primaryCmd: 'textbf' | 'textit',
  aliases: string[]
): boolean {
  const text = view.state.doc.toString();
  const { from, to } = view.state.selection.main;
  const enc = findEnclosingCommand(text, from, to, [primaryCmd, ...aliases]);

  if (enc) {
    const innerText = text.slice(enc.innerFrom, enc.innerTo);
    const nextFrom = Math.max(enc.outerFrom, from - (enc.innerFrom - enc.outerFrom));
    const nextTo = Math.min(enc.outerFrom + innerText.length, to - (enc.innerFrom - enc.outerFrom));
    view.dispatch({
      changes: { from: enc.outerFrom, to: enc.outerTo, insert: innerText },
      selection:
        from === to
          ? { anchor: Math.max(enc.outerFrom, Math.min(enc.outerFrom + innerText.length, nextFrom)) }
          : { anchor: enc.outerFrom, head: enc.outerFrom + innerText.length },
      scrollIntoView: true,
    });
    view.focus();
    return true;
  }

  const selected = view.state.sliceDoc(from, to);
  const prefix = `\\${primaryCmd}{`;
  const suffix = '}';
  view.dispatch({
    changes: { from, to, insert: `${prefix}${selected}${suffix}` },
    selection: {
      anchor: from + prefix.length,
      head: from + prefix.length + selected.length,
    },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

/**
 * Wraps selected lines in `\begin{itemize}` / `\begin{enumerate}` or inserts a starter list.
 */
export function insertLatexList(view: EditorView, env: 'itemize' | 'enumerate'): void {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to).trim();
  let snippet: string;
  if (selected) {
    const items = selected
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => `  \\item ${l.replace(/^\\item\s+/, '')}`)
      .join('\n');
    snippet = `\\begin{${env}}\n${items}\n\\end{${env}}`;
  } else {
    snippet = `\n\\begin{${env}}\n  \\item \n\\end{${env}}\n`;
  }
  view.dispatch({
    changes: { from, to, insert: snippet },
    selection: { anchor: from + snippet.indexOf('\\item ') + 6 },
    scrollIntoView: true,
  });
  view.focus();
}

export function editorIndentMore(view: EditorView): void {
  indentMore(view);
  view.focus();
}

export function editorIndentLess(view: EditorView): void {
  indentLess(view);
  view.focus();
}

// ─── CONTEXTUAL TABULAR EDITING ──────────────────────────────────────────────

interface TabularBlock {
  start: number;
  end: number;
  specFrom: number;
  specTo: number;
  colSpec: string;
  bodyFrom: number;
  bodyTo: number;
}

export function findEnclosingTabular(text: string, pos: number): TabularBlock | null {
  const openRe = /\\begin\{tabular\*?\}(?:\{[^}]*\})?\{([^}]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(text)) !== null) {
    const start = m.index;
    const bodyFrom = start + m[0].length;
    const closeIdx = text.indexOf('\\end{tabular', bodyFrom);
    if (closeIdx === -1) continue;
    const closeEnd = text.indexOf('}', closeIdx);
    const end = closeEnd >= 0 ? closeEnd + 1 : closeIdx + 12;
    if (pos >= start && pos <= end) {
      const specText = m[1]!;
      const specFrom = bodyFrom - specText.length - 1;
      const specTo = bodyFrom - 1;
      return { start, end, specFrom, specTo, colSpec: specText, bodyFrom, bodyTo: closeIdx };
    }
  }
  return null;
}

function countColumnsFromSpec(colSpec: string): number {
  const cleaned = colSpec.replace(/\{[^}]*\}/g, '').replace(/[|@\s>!<]/g, '');
  return Math.max(1, cleaned.length);
}

export function tabularAddRowAfter(view: EditorView): boolean {
  const text = view.state.doc.toString();
  const pos = view.state.selection.main.head;
  const tab = findEnclosingTabular(text, pos);
  if (!tab) return false;
  const cols = countColumnsFromSpec(tab.colSpec);
  const line = view.state.doc.lineAt(pos);
  const indent = line.text.match(/^(\s*)/)?.[1] ?? '    ';
  const newRow = `\n${indent}${Array.from({ length: cols }, () => ' ').join(' & ')} \\\\`;
  view.dispatch({
    changes: { from: line.to, to: line.to, insert: newRow },
    selection: { anchor: line.to + indent.length + 1 },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function tabularRemoveCurrentRow(view: EditorView): boolean {
  const text = view.state.doc.toString();
  const pos = view.state.selection.main.head;
  const tab = findEnclosingTabular(text, pos);
  if (!tab) return false;
  const line = view.state.doc.lineAt(pos);
  if (
    line.text.includes('\\begin{tabular') ||
    line.text.includes('\\end{tabular') ||
    !line.text.includes('&')
  ) {
    return false;
  }
  const delFrom = line.from;
  const delTo = Math.min(view.state.doc.length, line.to + 1);
  view.dispatch({
    changes: { from: delFrom, to: delTo, insert: '' },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function tabularAddColAfter(view: EditorView): boolean {
  const text = view.state.doc.toString();
  const pos = view.state.selection.main.head;
  const tab = findEnclosingTabular(text, pos);
  if (!tab) return false;

  const hasPipes = tab.colSpec.includes('|');
  const nextSpec = hasPipes ? `${tab.colSpec}c|` : `${tab.colSpec}c`;
  const body = text.slice(tab.bodyFrom, tab.bodyTo);
  const nextBody = body
    .split('\n')
    .map((line) => {
      if (!line.includes('\\\\')) return line;
      return line.replace(/\\\\/, '&   \\\\');
    })
    .join('\n');

  view.dispatch({
    changes: [
      { from: tab.specFrom, to: tab.specTo, insert: nextSpec },
      { from: tab.bodyFrom, to: tab.bodyTo, insert: nextBody },
    ],
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function tabularRemoveCurrentCol(view: EditorView): boolean {
  const text = view.state.doc.toString();
  const pos = view.state.selection.main.head;
  const tab = findEnclosingTabular(text, pos);
  if (!tab) return false;
  const cols = countColumnsFromSpec(tab.colSpec);
  if (cols <= 1) return false;

  // Remove last column token from colSpec
  const nextSpec = tab.colSpec.replace(/[lcrp](?:\{[^}]*\})?\|?$/, '') || 'c';
  const body = text.slice(tab.bodyFrom, tab.bodyTo);
  const nextBody = body
    .split('\n')
    .map((line) => {
      if (!line.includes('&') || !line.includes('\\\\')) return line;
      const idx = line.lastIndexOf('&');
      const bsIdx = line.indexOf('\\\\', idx);
      if (idx >= 0 && bsIdx >= 0) {
        return line.slice(0, idx).trimEnd() + ' ' + line.slice(bsIdx);
      }
      return line;
    })
    .join('\n');

  view.dispatch({
    changes: [
      { from: tab.specFrom, to: tab.specTo, insert: nextSpec },
      { from: tab.bodyFrom, to: tab.bodyTo, insert: nextBody },
    ],
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

// ─── EMACS & VIM KEYBINDING EXTENSIONS ───────────────────────────────────────

export function createEmacsKeymap(): Extension {
  return keymap.of([
    { key: 'Ctrl-a', run: cursorLineStart },
    { key: 'Ctrl-e', run: cursorLineEnd },
    { key: 'Ctrl-f', run: cursorCharRight },
    { key: 'Ctrl-b', run: cursorCharLeft },
    { key: 'Ctrl-n', run: cursorLineDown },
    { key: 'Ctrl-p', run: cursorLineUp },
    { key: 'Ctrl-d', run: deleteCharForward },
    { key: 'Alt-f', run: cursorGroupRight },
    { key: 'Alt-b', run: cursorGroupLeft },
    {
      key: 'Ctrl-k',
      run: (view) => {
        const pos = view.state.selection.main.head;
        const line = view.state.doc.lineAt(pos);
        const to = pos === line.to ? Math.min(view.state.doc.length, line.to + 1) : line.to;
        view.dispatch({ changes: { from: pos, to, insert: '' } });
        return true;
      },
    },
  ]);
}

export type VimMode = 'NORMAL' | 'INSERT';
const setVimModeEffect = StateEffect.define<VimMode>();
const vimModeField = StateField.define<VimMode>({
  create: () => 'NORMAL',
  update(val, tr) {
    for (const e of tr.effects) {
      if (e.is(setVimModeEffect)) return e.value;
    }
    return val;
  },
});

/**
 * Lightweight Vim modal editing extension (NORMAL / INSERT modes, hjkl, w/b/0/$,
 * i/a/o/O, x, dd, Escape) with callback for status bar indicator.
 */
export function createVimExtension(onModeChange?: (mode: VimMode) => void): Extension {
  let pendingKey = '';
  let lastYankedLine = '';

  const setMode = (view: EditorView, mode: VimMode) => {
    view.dispatch({ effects: setVimModeEffect.of(mode) });
    onModeChange?.(mode);
  };

  return [
    vimModeField,
    EditorView.domEventHandlers({
      keydown(event, view) {
        const mode = view.state.field(vimModeField);
        if (event.key === 'Escape') {
          pendingKey = '';
          if (mode !== 'NORMAL') {
            event.preventDefault();
            setMode(view, 'NORMAL');
            return true;
          }
          return false;
        }
        if (mode === 'INSERT') return false;
        if (event.ctrlKey || event.metaKey || event.altKey) return false;

        const key = event.key;
        if (key === 'i') {
          event.preventDefault();
          setMode(view, 'INSERT');
          return true;
        }
        if (key === 'a') {
          event.preventDefault();
          cursorCharRight(view);
          setMode(view, 'INSERT');
          return true;
        }
        if (key === 'o') {
          event.preventDefault();
          const line = view.state.doc.lineAt(view.state.selection.main.head);
          view.dispatch({
            changes: { from: line.to, to: line.to, insert: '\n' },
            selection: { anchor: line.to + 1 },
          });
          setMode(view, 'INSERT');
          return true;
        }
        if (key === 'O') {
          event.preventDefault();
          const line = view.state.doc.lineAt(view.state.selection.main.head);
          view.dispatch({
            changes: { from: line.from, to: line.from, insert: '\n' },
            selection: { anchor: line.from },
          });
          setMode(view, 'INSERT');
          return true;
        }
        if (key === 'h') {
          event.preventDefault();
          return cursorCharLeft(view);
        }
        if (key === 'l') {
          event.preventDefault();
          return cursorCharRight(view);
        }
        if (key === 'j') {
          event.preventDefault();
          return cursorLineDown(view);
        }
        if (key === 'k') {
          event.preventDefault();
          return cursorLineUp(view);
        }
        if (key === 'w') {
          event.preventDefault();
          return cursorGroupRight(view);
        }
        if (key === 'b') {
          event.preventDefault();
          return cursorGroupLeft(view);
        }
        if (key === '0') {
          event.preventDefault();
          return cursorLineStart(view);
        }
        if (key === '$') {
          event.preventDefault();
          return cursorLineEnd(view);
        }
        if (key === 'x') {
          event.preventDefault();
          return deleteCharForward(view);
        }
        if (key === 'G') {
          event.preventDefault();
          view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
          return true;
        }
        if (key === 'g') {
          event.preventDefault();
          if (pendingKey === 'g') {
            pendingKey = '';
            view.dispatch({ selection: { anchor: 0 }, scrollIntoView: true });
          } else {
            pendingKey = 'g';
          }
          return true;
        }
        if (key === 'd') {
          event.preventDefault();
          if (pendingKey === 'd') {
            pendingKey = '';
            const line = view.state.doc.lineAt(view.state.selection.main.head);
            lastYankedLine = line.text;
            return deleteLine(view);
          }
          pendingKey = 'd';
          return true;
        }
        if (key === 'y') {
          event.preventDefault();
          if (pendingKey === 'y') {
            pendingKey = '';
            lastYankedLine = view.state.doc.lineAt(view.state.selection.main.head).text;
          } else {
            pendingKey = 'y';
          }
          return true;
        }
        if (key === 'p' && lastYankedLine) {
          event.preventDefault();
          const line = view.state.doc.lineAt(view.state.selection.main.head);
          view.dispatch({
            changes: { from: line.to, to: line.to, insert: `\n${lastYankedLine}` },
            selection: { anchor: line.to + 1 },
          });
          return true;
        }

        // In NORMAL mode, block stray printable character insertions
        if (key.length === 1) {
          event.preventDefault();
          pendingKey = '';
          return true;
        }
        return false;
      },
    }),
  ];
}
