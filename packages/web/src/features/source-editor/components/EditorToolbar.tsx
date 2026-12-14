import React, { useState } from 'react';
import classNames from 'classnames';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import type { EditorEditMode, OverleafPreferences } from '../../../overleaf/preferences.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';
import type { EditorCursorContext, VimMode } from '../commands/formatting.js';

export type ToolbarPopover = null | 'heading' | 'table' | 'overflow';

export interface EditorToolbarProps {
  toolbarRef: React.RefObject<HTMLDivElement | null>;
  isTexFile: boolean;
  readOnly: boolean;
  prefs: OverleafPreferences;
  cursorCtx: EditorCursorContext;
  narrowToolbar: boolean;
  vimMode: VimMode;
  activePopover: ToolbarPopover;
  showSearchBar: boolean;
  onSetPopover: React.Dispatch<React.SetStateAction<ToolbarPopover>>;
  onChangeEditorMode?: (mode: EditorEditMode) => void;
  onUndo: () => void;
  onRedo: () => void;
  onBold: () => void;
  onItalic: () => void;
  onOpenLinkModal: () => void;
  onInsertSnippet: (before: string, after?: string, placeholder?: string, trigger?: boolean) => void;
  onInsertBlock: (snippet: string) => void;
  onOpenFigureModal: () => void;
  onOpenTableModal: (size: { rows: number; cols: number }) => void;
  onInsertList: (kind: 'itemize' | 'enumerate') => void;
  onIndentLess: () => void;
  onIndentMore: () => void;
  onToggleSymbolPalette?: () => void;
  onToggleSearch: () => void;
  onAddComment?: () => void;
}

export const EditorToolbar: React.FC<EditorToolbarProps> = ({
  toolbarRef,
  isTexFile,
  readOnly,
  prefs,
  cursorCtx,
  narrowToolbar,
  vimMode,
  activePopover,
  showSearchBar,
  onSetPopover,
  onChangeEditorMode,
  onUndo,
  onRedo,
  onBold,
  onItalic,
  onOpenLinkModal,
  onInsertSnippet,
  onInsertBlock,
  onOpenFigureModal,
  onOpenTableModal,
  onInsertList,
  onIndentLess,
  onIndentMore,
  onToggleSymbolPalette,
  onToggleSearch,
  onAddComment,
}) => {
  const { t } = useI18n();
  const [tableHover, setTableHover] = useState<{ rows: number; cols: number }>({
    rows: 3,
    cols: 3,
  });

  return (
    <div
      ref={toolbarRef}
      className="ol-cm-toolbar-wrapper d-flex align-items-center justify-content-between px-2"
      style={{
        height: '34px',
        backgroundColor: 'var(--editor-toolbar-bg, var(--bg-secondary-themed))',
        borderBottom: '1px solid var(--border-divider-themed)',
        color: 'var(--toolbar-btn-color, var(--content-primary-themed))',
        flexShrink: 0,
      }}
    >
      <div className="ol-toolbar-layout-left d-flex align-items-center gap-1" style={{ minWidth: 0 }}>
        {isTexFile && onChangeEditorMode && (
          <div className="editor-toggle-switch btn-group btn-group-sm me-1" role="group" aria-label="Editor mode">
            <button
              type="button"
              className={`btn btn-sm py-0 px-2 ${
                prefs.editorMode === 'code' ? 'btn-primary' : 'btn-outline-secondary'
              }`}
              style={{ fontSize: '11px', height: '22px' }}
              onClick={() => onChangeEditorMode('code')}
            >
              {t('editor.codeEditor')}
            </button>
            <button
              type="button"
              className={`btn btn-sm py-0 px-2 ${
                prefs.editorMode === 'visual' ? 'btn-primary' : 'btn-outline-secondary'
              }`}
              style={{ fontSize: '11px', height: '22px' }}
              onClick={() => onChangeEditorMode('visual')}
            >
              {t('editor.visualEditor')}
            </button>
          </div>
        )}

        <div className="ol-editor-toolbar-button-group">
          <button
            type="button"
            className="ol-cm-toolbar-button"
            disabled={readOnly}
            aria-disabled={readOnly}
            title={t('editor.undo')}
            onClick={onUndo}
          >
            <MaterialIcon type="undo" />
          </button>
          <button
            type="button"
            className="ol-cm-toolbar-button"
            disabled={readOnly}
            aria-disabled={readOnly}
            title={t('editor.redo')}
            onClick={onRedo}
          >
            <MaterialIcon type="redo" />
          </button>
        </div>

        <div className="ol-editor-toolbar-button-group position-relative">
          <button
            type="button"
            className="ol-cm-toolbar-button"
            style={{ width: 'auto', padding: '0 5px', fontSize: '12px', gap: '1px' }}
            disabled={readOnly}
            title="Section heading"
            onClick={() => onSetPopover((p) => (p === 'heading' ? null : 'heading'))}
          >
            <MaterialIcon type="title" style={{ fontSize: '16px' }} />
            <MaterialIcon type="arrow_drop_down" style={{ fontSize: '15px' }} />
          </button>
          {activePopover === 'heading' && (
            <ul className="dropdown-menu show shadow" style={{ top: '100%', left: 0, zIndex: 1060, minWidth: '175px' }}>
              {[
                { label: 'Chapter', cmd: '\\chapter{', ph: 'Chapter Title' },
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
                      onSetPopover(null);
                      onInsertSnippet(h.cmd, '}\n', h.ph);
                    }}
                  >
                    {h.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="ol-editor-toolbar-button-group">
          <button
            type="button"
            className={classNames('ol-cm-toolbar-button', { active: cursorCtx.isBold })}
            disabled={readOnly}
            title={t('editor.bold')}
            onClick={onBold}
          >
            <MaterialIcon type="format_bold" />
          </button>
          <button
            type="button"
            className={classNames('ol-cm-toolbar-button', { active: cursorCtx.isItalic })}
            disabled={readOnly}
            title={t('editor.italic')}
            onClick={onItalic}
          >
            <MaterialIcon type="format_italic" />
          </button>
          <button
            type="button"
            className="ol-cm-toolbar-button"
            disabled={readOnly}
            title={t('editor.insertLink')}
            onClick={onOpenLinkModal}
          >
            <MaterialIcon type="add_link" />
          </button>
          <button
            type="button"
            className="ol-cm-toolbar-button"
            disabled={readOnly}
            title={t('editor.inlineMath')}
            onClick={() => onInsertSnippet('$', '$', 'x^2')}
          >
            <span style={{ fontFamily: '"Noto Serif", serif', fontWeight: 700, fontSize: '14px' }}>
              x
            </span>
          </button>
          <button
            type="button"
            className="ol-cm-toolbar-button"
            disabled={readOnly}
            title={t('editor.displayMath')}
            onClick={() => onInsertBlock('\n\\[\n  E = mc^2\n\\]\n')}
          >
            <MaterialIcon type="functions" />
          </button>
        </div>

        {!narrowToolbar && (
          <>
            <div className="ol-editor-toolbar-button-group">
              <button
                type="button"
                className="ol-cm-toolbar-button"
                disabled={readOnly}
                title={t('editor.insertCite')}
                onClick={() => onInsertSnippet('\\cite{', '}', '', true)}
              >
                <MaterialIcon type="format_quote" />
              </button>
              <button
                type="button"
                className="ol-cm-toolbar-button"
                disabled={readOnly}
                title={t('editor.insertRef')}
                onClick={() => onInsertSnippet('\\ref{', '}', '', true)}
              >
                <MaterialIcon type="tag" />
              </button>
              <button
                type="button"
                className="ol-cm-toolbar-button"
                disabled={readOnly}
                title={t('editor.insertFigure')}
                onClick={onOpenFigureModal}
              >
                <MaterialIcon type="image" />
              </button>

              <div className="position-relative">
                <button
                  type="button"
                  className="ol-cm-toolbar-button"
                  disabled={readOnly}
                  title={t('editor.insertTable')}
                  onClick={() => onSetPopover((p) => (p === 'table' ? null : 'table'))}
                >
                  <MaterialIcon type="table_chart" />
                </button>
                {activePopover === 'table' && (
                  <div className="dropdown-menu show p-2 shadow" style={{ top: '100%', left: 0, zIndex: 1060 }}>
                    <div className="small text-muted mb-1 text-center">
                      {tableHover.rows} × {tableHover.cols}
                    </div>
                    <table style={{ borderCollapse: 'separate', borderSpacing: '2px' }}>
                      <tbody>
                        {Array.from({ length: 6 }, (_, rIdx) => (
                          <tr key={rIdx}>
                            {Array.from({ length: 6 }, (_, cIdx) => {
                              const r = rIdx + 1;
                              const c = cIdx + 1;
                              const active = r <= tableHover.rows && c <= tableHover.cols;
                              return (
                                <td
                                  key={cIdx}
                                  onMouseEnter={() => setTableHover({ rows: r, cols: c })}
                                  onClick={() => {
                                    onSetPopover(null);
                                    onOpenTableModal({ rows: r, cols: c });
                                  }}
                                  style={{
                                    width: '18px',
                                    height: '18px',
                                    cursor: 'pointer',
                                    border: active
                                      ? '1px solid var(--green-60)'
                                      : '1px solid var(--border-primary-themed)',
                                    backgroundColor: active ? 'var(--bg-accent-03)' : 'transparent',
                                  }}
                                />
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <button
                      type="button"
                      className="btn btn-outline-primary btn-sm w-100 mt-2 py-0"
                      style={{ fontSize: '11px' }}
                      onClick={() => {
                        onSetPopover(null);
                        onOpenTableModal({ rows: 3, cols: 3 });
                      }}
                    >
                      {t('editor.tableModalTitle')}…
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="ol-editor-toolbar-button-group">
              <button
                type="button"
                className="ol-cm-toolbar-button"
                disabled={readOnly}
                title={t('editor.bulletList')}
                onClick={() => onInsertList('itemize')}
              >
                <MaterialIcon type="format_list_bulleted" />
              </button>
              <button
                type="button"
                className="ol-cm-toolbar-button"
                disabled={readOnly}
                title={t('editor.numberedList')}
                onClick={() => onInsertList('enumerate')}
              >
                <MaterialIcon type="format_list_numbered" />
              </button>
              <button
                type="button"
                className="ol-cm-toolbar-button"
                disabled={readOnly}
                title={t('editor.decreaseIndent')}
                onClick={onIndentLess}
              >
                <MaterialIcon type="format_indent_decrease" />
              </button>
              <button
                type="button"
                className="ol-cm-toolbar-button"
                disabled={readOnly}
                title={t('editor.increaseIndent')}
                onClick={onIndentMore}
              >
                <MaterialIcon type="format_indent_increase" />
              </button>
            </div>
          </>
        )}

        {narrowToolbar && (
          <div className="ol-editor-toolbar-button-group position-relative">
            <button
              type="button"
              className="ol-cm-toolbar-button"
              disabled={readOnly}
              title={t('editor.moreTools')}
              onClick={() => onSetPopover((p) => (p === 'overflow' ? null : 'overflow'))}
            >
              <MaterialIcon type="more_horiz" />
            </button>
            {activePopover === 'overflow' && (
              <ul className="dropdown-menu show shadow" style={{ top: '100%', left: 0, zIndex: 1060, minWidth: '210px' }}>
                <li>
                  <button
                    type="button"
                    className="dropdown-item d-flex align-items-center gap-2"
                    onClick={() => {
                      onSetPopover(null);
                      onInsertSnippet('\\cite{', '}', '', true);
                    }}
                  >
                    <MaterialIcon type="format_quote" style={{ fontSize: '16px' }} />
                    <span>{t('editor.insertCite')}</span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="dropdown-item d-flex align-items-center gap-2"
                    onClick={() => {
                      onSetPopover(null);
                      onInsertSnippet('\\ref{', '}', '', true);
                    }}
                  >
                    <MaterialIcon type="tag" style={{ fontSize: '16px' }} />
                    <span>{t('editor.insertRef')}</span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="dropdown-item d-flex align-items-center gap-2"
                    onClick={() => {
                      onSetPopover(null);
                      onOpenFigureModal();
                    }}
                  >
                    <MaterialIcon type="image" style={{ fontSize: '16px' }} />
                    <span>{t('editor.insertFigure')}</span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="dropdown-item d-flex align-items-center gap-2"
                    onClick={() => {
                      onSetPopover(null);
                      onOpenTableModal({ rows: 3, cols: 3 });
                    }}
                  >
                    <MaterialIcon type="table_chart" style={{ fontSize: '16px' }} />
                    <span>{t('editor.insertTable')}</span>
                  </button>
                </li>
                <li>
                  <hr className="dropdown-divider" />
                </li>
                <li>
                  <button
                    type="button"
                    className="dropdown-item d-flex align-items-center gap-2"
                    onClick={() => {
                      onSetPopover(null);
                      onInsertList('itemize');
                    }}
                  >
                    <MaterialIcon type="format_list_bulleted" style={{ fontSize: '16px' }} />
                    <span>{t('editor.bulletList')}</span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="dropdown-item d-flex align-items-center gap-2"
                    onClick={() => {
                      onSetPopover(null);
                      onInsertList('enumerate');
                    }}
                  >
                    <MaterialIcon type="format_list_numbered" style={{ fontSize: '16px' }} />
                    <span>{t('editor.numberedList')}</span>
                  </button>
                </li>
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="ol-toolbar-layout-right">
        {prefs.keybindings === 'vim' && (
          <span
            className={`badge ${vimMode === 'INSERT' ? 'text-bg-success' : 'text-bg-secondary'}`}
            style={{ fontSize: '10px' }}
          >
            VIM {vimMode}
          </span>
        )}
        <span
          className="d-none d-xxl-inline text-muted"
          style={{ fontSize: '11px', fontFamily: 'var(--source-font-family, monospace)' }}
        >
          Ln {cursorCtx.line}, Col {cursorCtx.col}
        </span>
        {onToggleSymbolPalette && (
          <button
            type="button"
            className={classNames('ol-cm-toolbar-button', { active: prefs.showSymbolPalette })}
            disabled={readOnly}
            title={t('editor.symbolPalette')}
            onClick={onToggleSymbolPalette}
          >
            <span style={{ fontFamily: '"Noto Serif", serif', fontWeight: 700, fontSize: '14px' }}>
              Ω
            </span>
          </button>
        )}
        <button
          type="button"
          className={classNames('ol-cm-toolbar-button', { active: showSearchBar })}
          title={t('editor.toggleSearch')}
          onClick={onToggleSearch}
        >
          <MaterialIcon type="search" />
        </button>
        {onAddComment && (
          <button
            type="button"
            className="ol-cm-toolbar-button"
            title={t('editor.addComment')}
            onClick={onAddComment}
          >
            <MaterialIcon type="add_comment" />
          </button>
        )}
      </div>
    </div>
  );
};
