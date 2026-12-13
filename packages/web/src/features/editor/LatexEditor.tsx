import React, { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import type * as Y from 'yjs';
import type { Awareness } from 'y-protocols/awareness';
import { yCollab } from 'y-codemirror.next';
import { EditorState, type Extension } from '@codemirror/state';
import {
  EditorView,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  drawSelection,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  syntaxHighlighting,
} from '@codemirror/language';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { tags as t } from '@lezer/highlight';
import { bibtexSupport, latexSupport } from '@texmesh/latex-core';

export interface LatexEditorHandle {
  jumpToLine(line: number): void;
  getCursorLine(): { line: number; column: number };
  getSelectionRange(): { from: number; to: number; text: string };
}

export interface LatexEditorProps {
  ytext: Y.Text;
  awareness: Awareness;
  filePath: string;
  readOnly: boolean;
  getLabels: () => string[];
  getBibKeys: () => string[];
  onCompileShortcut?: () => void;
  onContentChange?: (text: string) => void;
}

const latexDarkHighlight = HighlightStyle.define([
  { tag: t.keyword, color: '#c084fc', fontWeight: '600' },
  { tag: t.tagName, color: '#38bdf8' },
  { tag: t.attributeValue, color: '#34d399' },
  { tag: t.typeName, color: '#fbbf24' },
  { tag: t.string, color: '#f472b6' },
  { tag: t.comment, color: '#64748b', fontStyle: 'italic' },
  { tag: t.number, color: '#fb923c' },
  { tag: t.brace, color: '#94a3b8' },
  { tag: t.squareBracket, color: '#94a3b8' },
  { tag: t.literal, color: '#a78bfa' },
  { tag: t.link, color: '#60a5fa', textDecoration: 'underline' },
  { tag: t.url, color: '#60a5fa' },
]);

const darkEditorTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      backgroundColor: '#0b1120',
      color: '#e2e8f0',
      fontSize: '13.5px',
    },
    '.cm-content': {
      padding: '12px 0',
      caretColor: '#38bdf8',
    },
    '.cm-gutters': {
      backgroundColor: '#070b14',
      color: '#475569',
      borderRight: '1px solid #1e293b',
    },
    '.cm-activeLine': {
      backgroundColor: '#1e293b44',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#1e293b88',
      color: '#cbd5e1',
    },
    '.cm-selectionBackground, ::selection': {
      backgroundColor: '#0284c744',
    },
    '.cm-tooltip.cm-tooltip-autocomplete': {
      backgroundColor: '#0f172a',
      border: '1px solid #334155',
      borderRadius: '8px',
      overflow: 'hidden',
    },
    '.cm-tooltip-autocomplete ul li[aria-selected]': {
      backgroundColor: '#0284c7',
      color: '#ffffff',
    },
  },
  { dark: true }
);

export const LatexEditor = forwardRef<LatexEditorHandle, LatexEditorProps>(
  function LatexEditor(
    { ytext, awareness, filePath, readOnly, getLabels, getBibKeys, onCompileShortcut, onContentChange },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const callbacksRef = useRef({ getLabels, getBibKeys, onCompileShortcut, onContentChange });
    callbacksRef.current = { getLabels, getBibKeys, onCompileShortcut, onContentChange };

    useImperativeHandle(ref, () => ({
      jumpToLine(line: number) {
        const view = viewRef.current;
        if (!view) return;
        const clamped = Math.max(1, Math.min(line, view.state.doc.lines));
        const lineObj = view.state.doc.line(clamped);
        view.dispatch({
          selection: { anchor: lineObj.from },
          effects: EditorView.scrollIntoView(lineObj.from, { y: 'center' }),
        });
        view.focus();
      },
      getCursorLine() {
        const view = viewRef.current;
        if (!view) return { line: 1, column: 0 };
        const pos = view.state.selection.main.head;
        const lineObj = view.state.doc.lineAt(pos);
        return { line: lineObj.number, column: pos - lineObj.from };
      },
      getSelectionRange() {
        const view = viewRef.current;
        if (!view) return { from: 0, to: 0, text: '' };
        const { from, to } = view.state.selection.main;
        return { from, to, text: view.state.doc.sliceString(from, to) };
      },
    }));

    useEffect(() => {
      if (!containerRef.current) return;

      const isBib = filePath.toLowerCase().endsWith('.bib');
      const isLatex = /\.(tex|sty|cls|ltx|tikz|pgf|dtx)$/i.test(filePath);

      const langExt: Extension[] = isBib
        ? [bibtexSupport()]
        : isLatex
          ? [
              latexSupport({
                getLabels: () => callbacksRef.current.getLabels(),
                getBibKeys: () => callbacksRef.current.getBibKeys(),
              }),
            ]
          : [];

      const compileKeymap = keymap.of([
        {
          key: 'Mod-s',
          run: () => {
            callbacksRef.current.onCompileShortcut?.();
            return true;
          },
        },
        {
          key: 'Mod-Enter',
          run: () => {
            callbacksRef.current.onCompileShortcut?.();
            return true;
          },
        },
      ]);

      const state = EditorState.create({
        doc: ytext.toString(),
        extensions: [
          lineNumbers(),
          foldGutter(),
          drawSelection(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          highlightSelectionMatches(),
          bracketMatching(),
          closeBrackets(),
          autocompletion(),
          history(),
          syntaxHighlighting(latexDarkHighlight),
          darkEditorTheme,
          ...langExt,
          compileKeymap,
          keymap.of([
            ...closeBracketsKeymap,
            ...completionKeymap,
            ...searchKeymap,
            ...foldKeymap,
            ...historyKeymap,
            ...defaultKeymap,
            indentWithTab,
          ]),
          EditorView.lineWrapping,
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
          yCollab(ytext, awareness),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              callbacksRef.current.onContentChange?.(update.state.doc.toString());
            }
          }),
        ],
      });

      const view = new EditorView({
        state,
        parent: containerRef.current,
      });
      viewRef.current = view;
      callbacksRef.current.onContentChange?.(ytext.toString());

      return () => {
        view.destroy();
        viewRef.current = null;
      };
    }, [ytext, awareness, filePath, readOnly]);

    return <div ref={containerRef} className="h-full w-full overflow-hidden" />;
  }
);
