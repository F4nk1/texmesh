import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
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
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, foldGutter, foldKeymap, indentOnInput } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap, startCompletion } from '@codemirror/autocomplete';
import {
  SearchQuery,
  findNext,
  findPrevious,
  getSearchQuery,
  highlightSelectionMatches,
  replaceAll,
  replaceNext,
  setSearchQuery,
} from '@codemirror/search';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import type { Awareness } from 'y-protocols/awareness';
import type { CommentThread, ProjectManifestEntry } from '@texmesh/protocol';
import {
  bibtexSupport,
  latexSupport,
  lintBibtexSource,
  lintLatexSource,
  type BibEntryMeta,
} from '@texmesh/latex-core';
import {
  buildOverleafEditorTheme,
  editorThemeCompartment,
} from '../../overleaf/cm6-theme.js';
import {
  resolveOverallTheme,
  type EditorEditMode,
  type OverleafPreferences,
} from '../../overleaf/preferences.js';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';
import { EditorFloatingMenu } from '../editor-floating-menu/EditorFloatingMenu.js';
import {
  createEmacsKeymap,
  createVimExtension,
  editorIndentLess,
  editorIndentMore,
  insertLatexList,
  inspectCursorContext,
  tabularAddColAfter,
  tabularAddRowAfter,
  tabularRemoveCurrentCol,
  tabularRemoveCurrentRow,
  toggleInlineCommand,
  type EditorCursorContext,
  type VimMode,
} from './commands/formatting.js';
import {
  createEquationPreviewExtension,
  createReviewHighlightsExtension,
  createVisualModeExtension,
  setReviewThreadsEffect,
} from './extensions/visual-mode.js';
import { BreadcrumbsBar } from './components/BreadcrumbsBar.js';
import { EditorContextMenu } from './components/EditorContextMenu.js';
import { EditorToolbar, type ToolbarPopover } from './components/EditorToolbar.js';
import { FigureModal } from './components/FigureModal.js';
import { LinkModal } from './components/LinkModal.js';
import { SearchForm } from './components/SearchForm.js';
import { SymbolPalette } from './components/SymbolPalette.js';
import { TableGeneratorModal } from './components/TableGeneratorModal.js';
import { TabularContextBar } from './components/TabularContextBar.js';

export interface LatexEditorHandle {
  jumpToLine: (line: number) => void;
  jumpToOffset: (from: number, to?: number) => void;
  getCursorLine: () => { line: number; column: number };
  getSelectionRange: () => { from: number; to: number; text: string };
  insertSnippet: (before: string, after?: string, placeholder?: string) => void;
  insertBlock: (snippet: string) => void;
  insertPreamblePackage: (pkg: string) => void;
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
  getBibEntries?: () => BibEntryMeta[];
  getProjectFiles?: () => string[];
  imageFiles?: ProjectManifestEntry[];
  getBlobPreviewUrl?: (entry: ProjectManifestEntry) => string | null;
  onUploadImage?: (file: File) => Promise<string | null>;
  commentThreads?: CommentThread[];
  activeCommentThreadId?: string | null;
  onCompileShortcut: () => void;
  onContentChange?: (text: string) => void;
  onCursorLineChange?: (line: number) => void;
  onAddComment?: () => void;
  onJumpToPdf?: () => void;
  onOpenProjectFile?: (filePath: string) => void;
  onOpenProjectSearch?: (initialQuery: string) => void;
  onChangeEditorMode?: (mode: EditorEditMode) => void;
  onToggleSymbolPalette?: () => void;
}

const wrapCompartment = new Compartment();
const closeBracketsCompartment = new Compartment();
const visualModeCompartment = new Compartment();
const equationPreviewCompartment = new Compartment();
const linterCompartment = new Compartment();
const keybindingsCompartment = new Compartment();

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
      getBibEntries,
      getProjectFiles,
      imageFiles = [],
      getBlobPreviewUrl,
      onUploadImage,
      commentThreads = [],
      activeCommentThreadId = null,
      onCompileShortcut,
      onContentChange,
      onCursorLineChange,
      onAddComment,
      onJumpToPdf,
      onOpenProjectFile,
      onOpenProjectSearch,
      onChangeEditorMode,
      onToggleSymbolPalette,
    },
    ref
  ) {
    const { locale, t } = useI18n();
    const containerRef = useRef<HTMLDivElement>(null);
    const toolbarRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const undoManagerRef = useRef<Y.UndoManager | null>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);

    const [activePopover, setActivePopover] = useState<ToolbarPopover>(null);
    const [cursorCtx, setCursorCtx] = useState<EditorCursorContext>({
      line: 1,
      col: 1,
      isBold: false,
      isItalic: false,
      insideTabular: false,
      breadcrumbs: [],
      linkedFileAtCursor: null,
    });
    const [narrowToolbar, setNarrowToolbar] = useState(false);
    const [vimMode, setVimMode] = useState<VimMode>('NORMAL');

    const [showFigureModal, setShowFigureModal] = useState(false);
    const [showTableModal, setShowTableModal] = useState<{ rows: number; cols: number } | null>(
      null
    );
    const [showLinkModal, setShowLinkModal] = useState(false);

    const [showSearchBar, setShowSearchBar] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [replaceTerm, setReplaceTerm] = useState('');
    const [searchCase, setSearchCase] = useState(false);
    const [searchRegex, setSearchRegex] = useState(false);
    const [searchWord, setSearchWord] = useState(false);
    const [matchSummary, setMatchSummary] = useState<{ current: number; total: number }>({
      current: 0,
      total: 0,
    });

    const [floatingPos, setFloatingPos] = useState<{ top: number; left: number } | null>(null);
    const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);

    const compileRef = useRef(onCompileShortcut);
    compileRef.current = onCompileShortcut;
    const changeRef = useRef(onContentChange);
    changeRef.current = onContentChange;
    const cursorLineRef = useRef(onCursorLineChange);
    cursorLineRef.current = onCursorLineChange;
    const labelsRef = useRef(getLabels);
    labelsRef.current = getLabels;
    const bibRef = useRef(getBibKeys);
    bibRef.current = getBibKeys;
    const bibEntriesRef = useRef(getBibEntries);
    bibEntriesRef.current = getBibEntries;
    const projectFilesRef = useRef(getProjectFiles);
    projectFilesRef.current = getProjectFiles;
    const localeRef = useRef(locale);
    localeRef.current = locale;

    const insertSnippet = useCallback(
      (before: string, after = '', placeholder = '', triggerAutocomplete = false) => {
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
        if (triggerAutocomplete) {
          requestAnimationFrame(() => startCompletion(view));
        }
      },
      [readOnly]
    );

    const insertBlock = useCallback(
      (snippet: string) => {
        const view = viewRef.current;
        if (!view || readOnly) return;
        const { from, to } = view.state.selection.main;
        view.dispatch({
          changes: { from, to, insert: snippet },
          selection: { anchor: from + snippet.length },
          scrollIntoView: true,
        });
        view.focus();
      },
      [readOnly]
    );

    const insertPreamblePackage = useCallback(
      (pkg: string) => {
        const view = viewRef.current;
        if (!view || readOnly) return;
        const text = view.state.doc.toString();
        const existingRe = new RegExp(`\\\\usepackage(?:\\[[^\\]]*\\])?\\{[^}]*\\b${pkg}\\b[^}]*\\}`);
        if (existingRe.test(text)) return;

        const beginDocIdx = text.indexOf('\\begin{document}');
        const docClassMatch = text.match(/\\documentclass(?:\[[^\]]*\])?\{[^}]+\}/);
        const insertPos =
          beginDocIdx >= 0
            ? beginDocIdx
            : docClassMatch
              ? (docClassMatch.index ?? 0) + docClassMatch[0].length
              : 0;
        const prefix = insertPos > 0 && text[insertPos - 1] !== '\n' ? '\n' : '';
        const snippet = `${prefix}\\usepackage{${pkg}}\n`;
        view.dispatch({
          changes: { from: insertPos, to: insertPos, insert: snippet },
          selection: { anchor: insertPos + snippet.length },
          scrollIntoView: true,
        });
        view.focus();
      },
      [readOnly]
    );

    const openCustomSearch = useCallback(() => {
      const view = viewRef.current;
      if (view) {
        const { from, to } = view.state.selection.main;
        if (to > from && to - from < 120) {
          const sel = view.state.sliceDoc(from, to);
          if (!sel.includes('\n')) setSearchTerm(sel);
        }
      }
      setShowSearchBar(true);
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }, []);

    const syncSearchQuery = useCallback(
      (term: string, rep: string, cs: boolean, rx: boolean, ww: boolean) => {
        const view = viewRef.current;
        if (!view) return;
        const q = new SearchQuery({
          search: term,
          replace: rep,
          caseSensitive: cs,
          regexp: rx,
          wholeWord: ww,
        });
        view.dispatch({ effects: setSearchQuery.of(q) });

        if (!term || !q.valid) {
          setMatchSummary({ current: 0, total: 0 });
          return;
        }
        try {
          const cursor = q.getCursor(view.state.doc);
          const head = view.state.selection.main.from;
          let total = 0;
          let current = 0;
          for (let step = cursor.next(); !step.done && total < 5000; step = cursor.next()) {
            total++;
            if (step.value.from <= head && head <= step.value.to) {
              current = total;
            }
          }
          setMatchSummary({ current, total });
        } catch {
          setMatchSummary({ current: 0, total: 0 });
        }
      },
      []
    );

    useEffect(() => {
      if (showSearchBar) {
        syncSearchQuery(searchTerm, replaceTerm, searchCase, searchRegex, searchWord);
      } else if (viewRef.current) {
        viewRef.current.dispatch({
          effects: setSearchQuery.of(new SearchQuery({ search: '' })),
        });
      }
    }, [showSearchBar, searchTerm, replaceTerm, searchCase, searchRegex, searchWord, syncSearchQuery]);

    useEffect(() => {
      const el = toolbarRef.current;
      if (!el) return;
      const ro = new ResizeObserver((entries) => {
        const w = entries[0]?.contentRect.width ?? 800;
        setNarrowToolbar(w < 610);
      });
      ro.observe(el);
      return () => ro.disconnect();
    }, [prefs.showEditorToolbar]);

    useImperativeHandle(
      ref,
      () => ({
        jumpToLine(line: number) {
          const view = viewRef.current;
          if (!view) return;
          const clamped = Math.max(1, Math.min(line, view.state.doc.lines));
          const info = view.state.doc.line(clamped);
          view.dispatch({ selection: { anchor: info.from }, scrollIntoView: true });
          view.focus();
        },
        jumpToOffset(from: number, to?: number) {
          const view = viewRef.current;
          if (!view) return;
          const len = view.state.doc.length;
          const clampedFrom = Math.max(0, Math.min(len, from));
          const clampedTo = to !== undefined ? Math.max(clampedFrom, Math.min(len, to)) : clampedFrom;
          view.dispatch({ selection: { anchor: clampedFrom, head: clampedTo }, scrollIntoView: true });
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
        insertBlock,
        insertPreamblePackage,
        execUndo() {
          undoManagerRef.current?.undo();
          viewRef.current?.focus();
        },
        execRedo() {
          undoManagerRef.current?.redo();
          viewRef.current?.focus();
        },
        execFind() {
          openCustomSearch();
        },
        execSelectAll() {
          const view = viewRef.current;
          if (!view) return;
          view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
          view.focus();
        },
      }),
      [insertBlock, insertPreamblePackage, insertSnippet, openCustomSearch]
    );

    const buildLinterExtension = useCallback((enabled: boolean, path: string) => {
      if (!enabled) return [];
      const isBib = path.toLowerCase().endsWith('.bib');
      const isTex = /\.(tex|sty|cls|dtx|ltx)$/i.test(path);
      if (!isBib && !isTex) return [];

      return [
        lintGutter(),
        linter(
          (view): Diagnostic[] => {
            const src = view.state.doc.toString();
            const diags = isBib
              ? lintBibtexSource(src, localeRef.current)
              : lintLatexSource(src, localeRef.current);
            return diags.map((d) => ({
              from: Math.min(d.from, view.state.doc.length),
              to: Math.min(Math.max(d.to, d.from), view.state.doc.length),
              severity: d.severity,
              message: d.message,
            }));
          },
          { delay: 450 }
        ),
      ];
    }, []);

    const buildKeybindingsExt = useCallback((mode: OverleafPreferences['keybindings']) => {
      if (mode === 'emacs') return createEmacsKeymap();
      if (mode === 'vim') return createVimExtension((m) => setVimMode(m));
      return [];
    }, []);

    useEffect(() => {
      const host = containerRef.current;
      if (!host) return;

      const isBib = filePath.toLowerCase().endsWith('.bib');
      const isTex = /\.(tex|sty|cls|dtx|ltx)$/i.test(filePath);

      const undoManager = new Y.UndoManager(ytext, { captureTimeout: 400 });
      undoManagerRef.current = undoManager;

      const langExts = isBib
        ? [bibtexSupport()]
        : isTex
          ? [
              latexSupport({
                getLabels: () => labelsRef.current(),
                getBibKeys: () => bibRef.current(),
                getBibEntries: () => bibEntriesRef.current?.() ?? [],
                getFilePaths: () => projectFilesRef.current?.() ?? [],
              }),
            ]
          : [];

      const resolvedTheme = resolveOverallTheme(prefs.overallTheme);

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
          wrapCompartment.of(prefs.wordWrap ? EditorView.lineWrapping : []),
          visualModeCompartment.of(
            prefs.editorMode === 'visual' && isTex ? createVisualModeExtension() : []
          ),
          equationPreviewCompartment.of(
            prefs.enableEquationPreview && prefs.editorMode !== 'visual' && isTex
              ? createEquationPreviewExtension(t('editor.equationPreview'))
              : []
          ),
          linterCompartment.of(buildLinterExtension(prefs.enableLinter, filePath)),
          keybindingsCompartment.of(buildKeybindingsExt(prefs.keybindings)),
          createReviewHighlightsExtension(),
          ...langExts,
          yCollab(ytext, awareness, { undoManager }),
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
              key: 'Mod-f',
              run: () => {
                openCustomSearch();
                return true;
              },
            },
            {
              key: 'Mod-h',
              run: () => {
                openCustomSearch();
                return true;
              },
            },
            {
              key: 'Mod-b',
              run: (view) => (readOnly ? false : toggleInlineCommand(view, 'textbf', ['bf'])),
            },
            {
              key: 'Mod-i',
              run: (view) =>
                readOnly ? false : toggleInlineCommand(view, 'textit', ['emph', 'it']),
            },
            ...yUndoManagerKeymap,
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...foldKeymap,
            indentWithTab,
          ]),
          editorThemeCompartment.of(
            buildOverleafEditorTheme({
              overallTheme: resolvedTheme,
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
            if (update.selectionSet || update.docChanged) {
              const ctx = inspectCursorContext(update.view);
              setCursorCtx(ctx);
              cursorLineRef.current?.(ctx.line);

              const { from, to } = update.state.selection.main;
              if (to > from && prefs.enableFloatingMenu && !readOnly) {
                const coords = update.view.coordsAtPos(to);
                const hostRect = containerRef.current?.getBoundingClientRect();
                if (coords && hostRect) {
                  setFloatingPos({
                    top: Math.max(8, coords.top - hostRect.top - 42),
                    left: Math.min(
                      Math.max(12, coords.left - hostRect.left),
                      Math.max(12, hostRect.width - 180)
                    ),
                  });
                }
              } else {
                setFloatingPos(null);
              }
            }
          }),
        ],
      });

      const view = new EditorView({ state, parent: host });
      viewRef.current = view;
      changeRef.current?.(ytext.toString());
      setCursorCtx(inspectCursorContext(view));

      return () => {
        undoManager.destroy();
        undoManagerRef.current = null;
        view.destroy();
        viewRef.current = null;
      };
    }, [ytext, awareness, filePath, readOnly]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const isTex = /\.(tex|sty|cls|dtx|ltx)$/i.test(filePath);
      const resolvedTheme = resolveOverallTheme(prefs.overallTheme);

      view.dispatch({
        effects: [
          editorThemeCompartment.reconfigure(
            buildOverleafEditorTheme({
              overallTheme: resolvedTheme,
              editorThemeId: prefs.editorThemeId,
              fontSize: prefs.fontSize,
              fontFamily: prefs.fontFamily,
              lineHeight: prefs.lineHeight,
            })
          ),
          wrapCompartment.reconfigure(prefs.wordWrap ? EditorView.lineWrapping : []),
          closeBracketsCompartment.reconfigure(prefs.autoCloseBrackets ? closeBrackets() : []),
          visualModeCompartment.reconfigure(
            prefs.editorMode === 'visual' && isTex ? createVisualModeExtension() : []
          ),
          equationPreviewCompartment.reconfigure(
            prefs.enableEquationPreview && prefs.editorMode !== 'visual' && isTex
              ? createEquationPreviewExtension(t('editor.equationPreview'))
              : []
          ),
          linterCompartment.reconfigure(buildLinterExtension(prefs.enableLinter, filePath)),
          keybindingsCompartment.reconfigure(buildKeybindingsExt(prefs.keybindings)),
        ],
      });
    }, [
      filePath,
      locale,
      prefs.overallTheme,
      prefs.editorThemeId,
      prefs.fontSize,
      prefs.fontFamily,
      prefs.lineHeight,
      prefs.wordWrap,
      prefs.autoCloseBrackets,
      prefs.editorMode,
      prefs.enableEquationPreview,
      prefs.enableLinter,
      prefs.keybindings,
      buildLinterExtension,
      buildKeybindingsExt,
      t,
    ]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view || !ytext.doc) return;
      const decodeOffset = (b64: string): number | null => {
        try {
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const rel = Y.decodeRelativePosition(bytes);
          const abs = Y.createAbsolutePositionFromRelativePosition(rel, ytext.doc!);
          return abs ? abs.index : null;
        } catch {
          return null;
        }
      };

      const ranges = commentThreads
        .filter((th) => th.filePath === filePath)
        .map((th) => {
          const from = decodeOffset(th.anchorFromB64);
          const to = decodeOffset(th.anchorToB64);
          if (from === null || to === null) return null;
          return {
            id: th.id,
            from: Math.min(from, to),
            to: Math.max(from, to),
            resolved: th.resolved,
          };
        })
        .filter((r): r is { id: string; from: number; to: number; resolved: boolean } => r !== null);

      view.dispatch({
        effects: setReviewThreadsEffect.of({ ranges, activeThreadId: activeCommentThreadId }),
      });
    }, [commentThreads, activeCommentThreadId, filePath, ytext]);

    const handleDropOnEditor = (e: React.DragEvent<HTMLDivElement>) => {
      const draggedPath = e.dataTransfer.getData('text/x-texmesh-file');
      if (!draggedPath || readOnly || !viewRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      const view = viewRef.current;
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head;
      const lower = draggedPath.toLowerCase();
      let snippet: string;
      if (/\.(png|jpg|jpeg|gif|webp|svg|pdf|eps)$/.test(lower)) {
        const base = draggedPath.split('/').pop()?.replace(/\.[^.]+$/, '') ?? 'fig';
        snippet = `\n\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=0.8\\textwidth]{${draggedPath}}\n  \\caption{${base}}\n  \\label{fig:${base.replace(/[^a-zA-Z0-9_-]/g, '_')}}\n\\end{figure}\n`;
      } else if (lower.endsWith('.bib')) {
        snippet = `\\bibliography{${draggedPath.replace(/\.bib$/i, '')}}`;
      } else if (lower.endsWith('.tex')) {
        snippet = `\\input{${draggedPath.replace(/\.tex$/i, '')}}\n`;
      } else {
        snippet = draggedPath;
      }
      view.dispatch({
        changes: { from: pos, to: pos, insert: snippet },
        selection: { anchor: pos + snippet.length },
        scrollIntoView: true,
      });
      view.focus();
    };

    const isTexFile = /\.(tex|sty|cls|dtx|ltx)$/i.test(filePath);

    return (
      <div className="ide-redesign-editor-content d-flex flex-column h-100 position-relative">
        {(activePopover || ctxMenu) && (
          <div
            className="ol-dropdown-backdrop"
            onClick={() => {
              setActivePopover(null);
              setCtxMenu(null);
            }}
          />
        )}

        {prefs.showEditorToolbar && (
          <EditorToolbar
            toolbarRef={toolbarRef}
            isTexFile={isTexFile}
            readOnly={readOnly}
            prefs={prefs}
            cursorCtx={cursorCtx}
            narrowToolbar={narrowToolbar}
            vimMode={vimMode}
            activePopover={activePopover}
            showSearchBar={showSearchBar}
            onSetPopover={setActivePopover}
            onChangeEditorMode={onChangeEditorMode}
            onUndo={() => {
              undoManagerRef.current?.undo();
              viewRef.current?.focus();
            }}
            onRedo={() => {
              undoManagerRef.current?.redo();
              viewRef.current?.focus();
            }}
            onBold={() => viewRef.current && toggleInlineCommand(viewRef.current, 'textbf', ['bf'])}
            onItalic={() =>
              viewRef.current && toggleInlineCommand(viewRef.current, 'textit', ['emph', 'it'])
            }
            onOpenLinkModal={() => setShowLinkModal(true)}
            onInsertSnippet={insertSnippet}
            onInsertBlock={insertBlock}
            onOpenFigureModal={() => setShowFigureModal(true)}
            onOpenTableModal={(sz) => setShowTableModal(sz)}
            onInsertList={(kind) => viewRef.current && insertLatexList(viewRef.current, kind)}
            onIndentLess={() => viewRef.current && editorIndentLess(viewRef.current)}
            onIndentMore={() => viewRef.current && editorIndentMore(viewRef.current)}
            onToggleSymbolPalette={onToggleSymbolPalette}
            onToggleSearch={() => (showSearchBar ? setShowSearchBar(false) : openCustomSearch())}
            onAddComment={onAddComment}
          />
        )}

        {cursorCtx.insideTabular && !readOnly && (
          <TabularContextBar
            onAddRowAfter={() => viewRef.current && tabularAddRowAfter(viewRef.current)}
            onRemoveRow={() => viewRef.current && tabularRemoveCurrentRow(viewRef.current)}
            onAddColAfter={() => viewRef.current && tabularAddColAfter(viewRef.current)}
            onRemoveCol={() => viewRef.current && tabularRemoveCurrentCol(viewRef.current)}
          />
        )}

        {prefs.showBreadcrumbs && (
          <BreadcrumbsBar
            filePath={filePath}
            breadcrumbs={cursorCtx.breadcrumbs}
            onJumpToLine={(line) => {
              const view = viewRef.current;
              if (!view) return;
              const info = view.state.doc.line(Math.min(line, view.state.doc.lines));
              view.dispatch({ selection: { anchor: info.from }, scrollIntoView: true });
              view.focus();
            }}
          />
        )}

        {showSearchBar && (
          <SearchForm
            inputRef={searchInputRef}
            searchTerm={searchTerm}
            replaceTerm={replaceTerm}
            searchCase={searchCase}
            searchRegex={searchRegex}
            searchWord={searchWord}
            readOnly={readOnly}
            matchSummary={matchSummary}
            onSearchTermChange={setSearchTerm}
            onReplaceTermChange={setReplaceTerm}
            onToggleCase={() => setSearchCase((v) => !v)}
            onToggleRegex={() => setSearchRegex((v) => !v)}
            onToggleWord={() => setSearchWord((v) => !v)}
            onFindPrev={() => {
              if (viewRef.current) {
                findPrevious(viewRef.current);
                syncSearchQuery(searchTerm, replaceTerm, searchCase, searchRegex, searchWord);
              }
            }}
            onFindNext={() => {
              if (viewRef.current) {
                findNext(viewRef.current);
                syncSearchQuery(searchTerm, replaceTerm, searchCase, searchRegex, searchWord);
              }
            }}
            onReplaceNext={() => {
              if (viewRef.current && getSearchQuery(viewRef.current.state).search) {
                replaceNext(viewRef.current);
                syncSearchQuery(searchTerm, replaceTerm, searchCase, searchRegex, searchWord);
              }
            }}
            onReplaceAll={() => {
              if (viewRef.current && getSearchQuery(viewRef.current.state).search) {
                replaceAll(viewRef.current);
                syncSearchQuery(searchTerm, replaceTerm, searchCase, searchRegex, searchWord);
              }
            }}
            onOpenProjectSearch={onOpenProjectSearch}
            onClose={() => {
              setShowSearchBar(false);
              viewRef.current?.focus();
            }}
          />
        )}

        <div
          className="position-relative flex-grow-1"
          style={{ minHeight: 0, overflow: 'hidden' }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('text/x-texmesh-file')) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
            }
          }}
          onDrop={handleDropOnEditor}
          onContextMenu={(e) => {
            e.preventDefault();
            setCtxMenu({ x: e.clientX, y: e.clientY });
          }}
        >
          <div ref={containerRef} className="h-100 w-100" />

          {floatingPos && !readOnly && (
            <EditorFloatingMenu
              top={floatingPos.top}
              left={floatingPos.left}
              onAddComment={onAddComment}
              onBold={() => viewRef.current && toggleInlineCommand(viewRef.current, 'textbf', ['bf'])}
              onItalic={() =>
                viewRef.current && toggleInlineCommand(viewRef.current, 'textit', ['emph', 'it'])
              }
              onInlineMath={() => insertSnippet('$', '$')}
              onDismiss={() => setFloatingPos(null)}
            />
          )}

          {ctxMenu && (
            <EditorContextMenu
              x={ctxMenu.x}
              y={ctxMenu.y}
              readOnly={readOnly}
              linkedFileAtCursor={cursorCtx.linkedFileAtCursor}
              onJumpToPdf={onJumpToPdf}
              onAddComment={onAddComment}
              onOpenProjectFile={onOpenProjectFile}
              onBold={() => viewRef.current && toggleInlineCommand(viewRef.current, 'textbf', ['bf'])}
              onItalic={() =>
                viewRef.current && toggleInlineCommand(viewRef.current, 'textit', ['emph', 'it'])
              }
              onCopy={() => {
                const view = viewRef.current;
                if (!view) return;
                const { from, to } = view.state.selection.main;
                const sel = view.state.sliceDoc(from, to);
                if (sel) void navigator.clipboard?.writeText(sel);
              }}
              onClose={() => setCtxMenu(null)}
            />
          )}
        </div>

        {prefs.showSymbolPalette && !readOnly && (
          <SymbolPalette onInsert={insertBlock} onClose={onToggleSymbolPalette} />
        )}

        {showFigureModal && (
          <FigureModal
            imageFiles={imageFiles}
            getBlobPreviewUrl={getBlobPreviewUrl}
            onUploadImage={onUploadImage}
            onInsert={insertBlock}
            onClose={() => setShowFigureModal(false)}
          />
        )}
        {showTableModal && (
          <TableGeneratorModal
            initialRows={showTableModal.rows}
            initialCols={showTableModal.cols}
            onInsert={insertBlock}
            onClose={() => setShowTableModal(null)}
          />
        )}
        {showLinkModal && (
          <LinkModal
            initialText={
              viewRef.current
                ? viewRef.current.state.sliceDoc(
                    viewRef.current.state.selection.main.from,
                    viewRef.current.state.selection.main.to
                  )
                : ''
            }
            onInsert={insertBlock}
            onClose={() => setShowLinkModal(false)}
          />
        )}
      </div>
    );
  }
);
