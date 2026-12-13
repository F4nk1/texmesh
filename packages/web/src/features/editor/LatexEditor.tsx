import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  rectangularSelection,
} from '@codemirror/view';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  undo,
  redo,
} from '@codemirror/commands';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
} from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { searchKeymap, openSearchPanel, highlightSelectionMatches } from '@codemirror/search';
import { yCollab } from 'y-codemirror.next';
import type * as Y from 'yjs';
import type { Awareness } from 'y-protocols/awareness';
import { bibtexSupport, latexSupport } from '@texmesh/latex-core';
import {
  buildOverleafEditorTheme,
  editorThemeCompartment,
} from '../../overleaf/cm6-theme.js';
import type { OverleafPreferences } from '../../overleaf/preferences.js';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';

export interface LatexEditorHandle {
  jumpToLine: (line: number) => void;
  getCursorLine: () => { line: number; column: number };
  getSelectionRange: () => { from: number; to: number; text: string };
  insertSnippet: (before: string, after?: string, placeholder?: string) => void;
  execUndo: () => void;
  execRedo: () => void;
  execFind: () => void;
  execSelectAll: () => void;
}

export interface LatexEditorProps {
  ytext: Y.Text;
  awareness: Awareness;
  filePath: string;
  readOnly?: boolean;
  prefs: OverleafPreferences;
  getLabels: () => string[];
  getBibKeys: () => string[];
  onCompileShortcut: () => void;
  onContentChange?: (text: string) => void;
  onAddComment?: () => void;
}

const wrapCompartment = new Compartment();
const closeBracketsCompartment = new Compartment();

const LATEX_SYMBOLS: Array<{ glyph: string; cmd: string; label: string }> = [
  { glyph: 'α', cmd: '\\alpha', label: 'alpha' },
  { glyph: 'β', cmd: '\\beta', label: 'beta' },
  { glyph: 'γ', cmd: '\\gamma', label: 'gamma' },
  { glyph: 'δ', cmd: '\\delta', label: 'delta' },
  { glyph: 'ε', cmd: '\\varepsilon', label: 'epsilon' },
  { glyph: 'θ', cmd: '\\theta', label: 'theta' },
  { glyph: 'λ', cmd: '\\lambda', label: 'lambda' },
  { glyph: 'μ', cmd: '\\mu', label: 'mu' },
  { glyph: 'π', cmd: '\\pi', label: 'pi' },
  { glyph: 'σ', cmd: '\\sigma', label: 'sigma' },
  { glyph: 'φ', cmd: '\\varphi', label: 'phi' },
  { glyph: 'ω', cmd: '\\omega', label: 'omega' },
  { glyph: 'Σ', cmd: '\\sum_{i=1}^{n}', label: 'sum' },
  { glyph: '∫', cmd: '\\int_{a}^{b}', label: 'integral' },
  { glyph: '∏', cmd: '\\prod_{i=1}^{n}', label: 'product' },
  { glyph: '∂', cmd: '\\partial', label: 'partial' },
  { glyph: '∇', cmd: '\\nabla', label: 'nabla' },
  { glyph: '∞', cmd: '\\infty', label: 'infinity' },
  { glyph: '±', cmd: '\\pm', label: 'plus-minus' },
  { glyph: '×', cmd: '\\times', label: 'times' },
  { glyph: '≤', cmd: '\\leq', label: 'less or equal' },
  { glyph: '≥', cmd: '\\geq', label: 'greater or equal' },
  { glyph: '≠', cmd: '\\neq', label: 'not equal' },
  { glyph: '≈', cmd: '\\approx', label: 'approx' },
  { glyph: '∈', cmd: '\\in', label: 'element of' },
  { glyph: '⊂', cmd: '\\subset', label: 'subset' },
  { glyph: '→', cmd: '\\rightarrow', label: 'right arrow' },
  { glyph: '⇒', cmd: '\\Rightarrow', label: 'implies' },
  { glyph: '↔', cmd: '\\leftrightarrow', label: 'iff' },
  { glyph: 'ℝ', cmd: '\\mathbb{R}', label: 'reals' },
];

type ToolbarPopover = null | 'heading' | 'table' | 'symbol';

export const LatexEditor = React.forwardRef<LatexEditorHandle, LatexEditorProps>(
  function LatexEditor(
    {
      ytext,
      awareness,
      filePath,
      readOnly = false,
      prefs,
      getLabels,
      getBibKeys,
      onCompileShortcut,
      onContentChange,
      onAddComment,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const [activePopover, setActivePopover] = useState<ToolbarPopover>(null);
    const [tableHover, setTableHover] = useState<{ rows: number; cols: number }>({ rows: 3, cols: 3 });
    const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });

    const compileRef = useRef(onCompileShortcut);
    compileRef.current = onCompileShortcut;
    const changeRef = useRef(onContentChange);
    changeRef.current = onContentChange;
    const labelsRef = useRef(getLabels);
    labelsRef.current = getLabels;
    const bibRef = useRef(getBibKeys);
    bibRef.current = getBibKeys;

    const insertSnippet = (before: string, after = '', placeholder = '') => {
      const view = viewRef.current;
      if (!view || readOnly) return;
      const { from, to } = view.state.selection.main;
      const selected = view.state.sliceDoc(from, to);
      const inner = selected || placeholder;
      const insert = `${before}${inner}${after}`;
      view.dispatch({
        changes: { from, to, insert },
        selection: {
          anchor: from + before.length,
          head: from + before.length + inner.length,
        },
        scrollIntoView: true,
      });
      view.focus();
    };

    const insertBlock = (snippet: string) => {
      const view = viewRef.current;
      if (!view || readOnly) return;
      const { from, to } = view.state.selection.main;
      view.dispatch({
        changes: { from, to, insert: snippet },
        selection: { anchor: from + snippet.length },
        scrollIntoView: true,
      });
      view.focus();
    };

    const insertLatexTable = (rows: number, cols: number) => {
      const colSpec = 'c'.repeat(cols);
      const headerCells = Array.from({ length: cols }, (_, c) => `Col ${c + 1}`).join(' & ');
      const bodyRows = Array.from({ length: Math.max(1, rows - 1) }, () =>
        `    ${Array.from({ length: cols }, () => ' ').join(' & ')} \\\\`
      ).join('\n');
      const latex = `\n\\begin{table}[htbp]\n  \\centering\n  \\begin{tabular}{${colSpec}}\n    \\hline\n    ${headerCells} \\\\\n    \\hline\n${bodyRows}\n    \\hline\n  \\end{tabular}\n  \\caption{Caption}\n  \\label{tab:my_label}\n\\end{table}\n`;
      insertBlock(latex);
    };

    useImperativeHandle(ref, () => ({
      jumpToLine(line: number) {
        const view = viewRef.current;
        if (!view) return;
        const clamped = Math.max(1, Math.min(line, view.state.doc.lines));
        const info = view.state.doc.line(clamped);
        view.dispatch({
          selection: { anchor: info.from },
          scrollIntoView: true,
        });
        view.focus();
      },
      getCursorLine() {
        const view = viewRef.current;
        if (!view) return { line: 1, column: 0 };
        const pos = view.state.selection.main.head;
        const line = view.state.doc.lineAt(pos);
        return { line: line.number, column: pos - line.from };
      },
      getSelectionRange() {
        const view = viewRef.current;
        if (!view) return { from: 0, to: 0, text: '' };
        const { from, to } = view.state.selection.main;
        return { from, to, text: view.state.sliceDoc(from, to) };
      },
      insertSnippet,
      execUndo() {
        if (viewRef.current) undo(viewRef.current);
      },
      execRedo() {
        if (viewRef.current) redo(viewRef.current);
      },
      execFind() {
        if (viewRef.current) openSearchPanel(viewRef.current);
      },
      execSelectAll() {
        const view = viewRef.current;
        if (!view) return;
        view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
        view.focus();
      },
    }));

    // Mount CodeMirror 6 instance
    useEffect(() => {
      const host = containerRef.current;
      if (!host) return;

      const isBib = filePath.toLowerCase().endsWith('.bib');
      const isTex = /\.(tex|sty|cls|dtx|ltx)$/i.test(filePath);

      const langExts = isBib
        ? [bibtexSupport()]
        : isTex
          ? [
              latexSupport({
                getLabels: () => labelsRef.current(),
                getBibKeys: () => bibRef.current(),
              }),
            ]
          : [];

      const state = EditorState.create({
        doc: ytext.toString(),
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          foldGutter(),
          drawSelection(),
          rectangularSelection(),
          indentOnInput(),
          bracketMatching(),
          closeBracketsCompartment.of(prefs.autoCloseBrackets ? closeBrackets() : []),
          highlightSelectionMatches(),
          history(),
          wrapCompartment.of(prefs.wordWrap ? EditorView.lineWrapping : []),
          ...langExts,
          yCollab(ytext, awareness),
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
          keymap.of([
            {
              key: 'Mod-Enter',
              run: () => {
                compileRef.current();
                return true;
              },
            },
            {
              key: 'Mod-s',
              run: () => {
                compileRef.current();
                return true;
              },
            },
            {
              key: 'Mod-b',
              run: () => {
                insertSnippet('\\textbf{', '}', 'bold text');
                return true;
              },
            },
            {
              key: 'Mod-i',
              run: () => {
                insertSnippet('\\textit{', '}', 'italic text');
                return true;
              },
            },
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...foldKeymap,
            indentWithTab,
          ]),
          editorThemeCompartment.of(
            buildOverleafEditorTheme({
              overallTheme: prefs.overallTheme,
              editorThemeId: prefs.editorThemeId,
              fontSize: prefs.fontSize,
              fontFamily: prefs.fontFamily,
              lineHeight: prefs.lineHeight,
            })
          ),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              changeRef.current?.(update.state.doc.toString());
            }
            if (update.selectionSet) {
              const head = update.state.selection.main.head;
              const line = update.state.doc.lineAt(head);
              setCursorPos({ line: line.number, col: head - line.from + 1 });
            }
          }),
        ],
      });

      const view = new EditorView({ state, parent: host });
      viewRef.current = view;
      changeRef.current?.(ytext.toString());
      setCursorPos({ line: 1, col: 1 });

      return () => {
        view.destroy();
        viewRef.current = null;
      };
    }, [ytext, awareness, filePath, readOnly]);

    // Dynamically reconfigure Overleaf CM6 theme, font, size, lineHeight, wrap & brackets
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: [
          editorThemeCompartment.reconfigure(
            buildOverleafEditorTheme({
              overallTheme: prefs.overallTheme,
              editorThemeId: prefs.editorThemeId,
              fontSize: prefs.fontSize,
              fontFamily: prefs.fontFamily,
              lineHeight: prefs.lineHeight,
            })
          ),
          wrapCompartment.reconfigure(prefs.wordWrap ? EditorView.lineWrapping : []),
          closeBracketsCompartment.reconfigure(prefs.autoCloseBrackets ? closeBrackets() : []),
        ],
      });
    }, [
      prefs.overallTheme,
      prefs.editorThemeId,
      prefs.fontSize,
      prefs.fontFamily,
      prefs.lineHeight,
      prefs.wordWrap,
      prefs.autoCloseBrackets,
    ]);

    return (
      <div className="ide-redesign-editor-content d-flex flex-column h-100">
        {activePopover && (
          <div className="ol-dropdown-backdrop" onClick={() => setActivePopover(null)} />
        )}

        {prefs.showEditorToolbar && (
          <div
            className="ol-cm-toolbar-wrapper d-flex align-items-center justify-content-between px-2"
            style={{
              height: '32px',
              backgroundColor: 'var(--editor-toolbar-bg, var(--bg-secondary-themed))',
              borderBottom: '1px solid var(--border-divider-themed)',
              color: 'var(--toolbar-btn-color, var(--content-primary-themed))',
              flexShrink: 0,
            }}
          >
            <div className="ol-toolbar-layout-left">
              <div className="ol-editor-toolbar-button-group">
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  disabled={readOnly}
                  aria-disabled={readOnly}
                  title="Undo (Ctrl+Z)"
                  onClick={() => viewRef.current && undo(viewRef.current)}
                >
                  <MaterialIcon type="undo" />
                </button>
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  disabled={readOnly}
                  aria-disabled={readOnly}
                  title="Redo (Ctrl+Y)"
                  onClick={() => viewRef.current && redo(viewRef.current)}
                >
                  <MaterialIcon type="redo" />
                </button>
              </div>

              {/* Heading Dropdown */}
              <div className="ol-editor-toolbar-button-group position-relative">
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  style={{ width: 'auto', padding: '0 6px', fontSize: '12px', gap: '2px' }}
                  disabled={readOnly}
                  title="Section heading"
                  onClick={() => setActivePopover((p) => (p === 'heading' ? null : 'heading'))}
                >
                  <span>Heading</span>
                  <MaterialIcon type="arrow_drop_down" style={{ fontSize: '16px' }} />
                </button>
                {activePopover === 'heading' && (
                  <ul
                    className="dropdown-menu show"
                    style={{ top: '100%', left: 0, zIndex: 1000, minWidth: '170px' }}
                  >
                    {[
                      { label: 'Section', cmd: '\\section{', ph: 'Section Title' },
                      { label: 'Subsection', cmd: '\\subsection{', ph: 'Subsection' },
                      { label: 'Subsubsection', cmd: '\\subsubsection{', ph: 'Subsubsection' },
                      { label: 'Paragraph', cmd: '\\paragraph{', ph: 'Paragraph' },
                    ].map((h) => (
                      <li key={h.label}>
                        <button
                          type="button"
                          className="dropdown-item"
                          onClick={() => {
                            setActivePopover(null);
                            insertSnippet(h.cmd, '}\n', h.ph);
                          }}
                        >
                          {h.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Formatting & Math */}
              <div className="ol-editor-toolbar-button-group">
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  disabled={readOnly}
                  title="Bold (Ctrl+B)"
                  onClick={() => insertSnippet('\\textbf{', '}', 'bold')}
                >
                  <MaterialIcon type="format_bold" />
                </button>
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  disabled={readOnly}
                  title="Italic (Ctrl+I)"
                  onClick={() => insertSnippet('\\textit{', '}', 'italic')}
                >
                  <MaterialIcon type="format_italic" />
                </button>
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  disabled={readOnly}
                  title="Inline Math ($...$)"
                  onClick={() => insertSnippet('$', '$', 'x^2')}
                >
                  <span style={{ fontFamily: '"Noto Serif", serif', fontWeight: 700, fontSize: '14px' }}>
                    x
                  </span>
                </button>
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  disabled={readOnly}
                  title="Display Equation"
                  onClick={() =>
                    insertBlock('\n\\begin{equation}\n  E = mc^2\n\\end{equation}\n')
                  }
                >
                  <MaterialIcon type="functions" />
                </button>

                {/* Symbol Picker Popover */}
                <div className="position-relative">
                  <button
                    type="button"
                    className="ol-cm-toolbar-button"
                    disabled={readOnly}
                    title="Insert LaTeX Symbol"
                    onClick={() => setActivePopover((p) => (p === 'symbol' ? null : 'symbol'))}
                  >
                    <span style={{ fontFamily: '"Noto Serif", serif', fontSize: '14px', fontWeight: 600 }}>
                      Ω
                    </span>
                  </button>
                  {activePopover === 'symbol' && (
                    <div
                      className="dropdown-menu show p-2"
                      style={{ top: '100%', left: 0, zIndex: 1000, width: '240px' }}
                    >
                      <div className="small fw-semibold mb-1 px-1 text-muted">Insert Symbol</div>
                      <div className="d-flex flex-wrap gap-1">
                        {LATEX_SYMBOLS.map((s) => (
                          <button
                            key={s.cmd}
                            type="button"
                            className="btn btn-sm btn-outline-secondary p-0 d-inline-flex align-items-center justify-content-center"
                            style={{ width: '32px', height: '28px', fontSize: '14px' }}
                            title={`${s.label} (${s.cmd})`}
                            onClick={() => {
                              setActivePopover(null);
                              insertBlock(s.cmd);
                            }}
                          >
                            {s.glyph}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Citation, Ref, Figure, Interactive Table Grid */}
              <div className="ol-editor-toolbar-button-group">
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  disabled={readOnly}
                  title="Insert Citation (\\cite{})"
                  onClick={() => insertSnippet('\\cite{', '}', 'key')}
                >
                  <MaterialIcon type="format_quote" />
                </button>
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  disabled={readOnly}
                  title="Insert Cross-Reference (\\ref{})"
                  onClick={() => insertSnippet('\\ref{', '}', 'label')}
                >
                  <MaterialIcon type="link" />
                </button>
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  disabled={readOnly}
                  title="Insert Figure"
                  onClick={() =>
                    insertBlock(
                      '\n\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{assets/figure.png}\n  \\caption{Caption}\n  \\label{fig:example}\n\\end{figure}\n'
                    )
                  }
                >
                  <MaterialIcon type="image" />
                </button>

                {/* Overleaf Interactive Table Grid Picker */}
                <div className="position-relative">
                  <button
                    type="button"
                    className="ol-cm-toolbar-button"
                    disabled={readOnly}
                    title="Insert Table"
                    onClick={() => setActivePopover((p) => (p === 'table' ? null : 'table'))}
                  >
                    <MaterialIcon type="table_chart" />
                  </button>
                  {activePopover === 'table' && (
                    <div
                      className="dropdown-menu show p-2"
                      style={{ top: '100%', left: 0, zIndex: 1000 }}
                    >
                      <div className="small text-muted mb-1 text-center">
                        {tableHover.rows} × {tableHover.cols} table
                      </div>
                      <table
                        className="ol-cm-toolbar-table-grid"
                        style={{ borderCollapse: 'separate', borderSpacing: '2px' }}
                      >
                        <tbody>
                          {Array.from({ length: 8 }, (_, rIdx) => (
                            <tr key={rIdx}>
                              {Array.from({ length: 8 }, (_, cIdx) => {
                                const r = rIdx + 1;
                                const c = cIdx + 1;
                                const active = r <= tableHover.rows && c <= tableHover.cols;
                                return (
                                  <td
                                    key={cIdx}
                                    onMouseEnter={() => setTableHover({ rows: r, cols: c })}
                                    onClick={() => {
                                      setActivePopover(null);
                                      insertLatexTable(r, c);
                                    }}
                                    style={{
                                      width: '16px',
                                      height: '16px',
                                      cursor: 'pointer',
                                      border: active
                                        ? '1px solid var(--green-60)'
                                        : '1px solid var(--border-primary-themed)',
                                      backgroundColor: active
                                        ? 'var(--bg-accent-03)'
                                        : 'transparent',
                                    }}
                                  />
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Lists */}
              <div className="ol-editor-toolbar-button-group">
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  disabled={readOnly}
                  title="Bulleted list (itemize)"
                  onClick={() =>
                    insertBlock('\n\\begin{itemize}\n  \\item First item\n  \\item Second item\n\\end{itemize}\n')
                  }
                >
                  <MaterialIcon type="format_list_bulleted" />
                </button>
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  disabled={readOnly}
                  title="Numbered list (enumerate)"
                  onClick={() =>
                    insertBlock(
                      '\n\\begin{enumerate}\n  \\item First item\n  \\item Second item\n\\end{enumerate}\n'
                    )
                  }
                >
                  <MaterialIcon type="format_list_numbered" />
                </button>
              </div>
            </div>

            <div className="ol-toolbar-layout-right">
              <span
                className="d-none d-xl-inline text-muted"
                style={{ fontSize: '11px', fontFamily: 'var(--source-font-family, monospace)' }}
              >
                Ln {cursorPos.line}, Col {cursorPos.col}
              </span>
              <button
                type="button"
                className="ol-cm-toolbar-button"
                title="Find and Replace (Ctrl+F)"
                onClick={() => viewRef.current && openSearchPanel(viewRef.current)}
              >
                <MaterialIcon type="search" />
              </button>
              {onAddComment && (
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  title="Add comment"
                  onClick={onAddComment}
                >
                  <MaterialIcon type="add_comment" />
                </button>
              )}
            </div>
          </div>
        )}

        <div ref={containerRef} style={{ flex: 1, minHeight: 0, overflow: 'hidden' }} />
      </div>
    );
  }
);
