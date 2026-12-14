import React from 'react';
import type { OverleafPreferences } from '../../../overleaf/preferences.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export type OpenMenu = null | 'file' | 'edit' | 'insert' | 'view' | 'format' | 'help' | 'layout';

export interface MenuBarProps {
  openMenu: OpenMenu;
  canEdit: boolean;
  pdfUrl: string | null;
  prefs: OverleafPreferences;
  resolvedTheme: 'light' | 'dark';
  onSetOpenMenu: React.Dispatch<React.SetStateAction<OpenMenu>>;
  onNewFile: () => void;
  onImportZip: () => void;
  onOpenHistory: () => void;
  onOpenWordCount: () => void;
  onDownloadSourceZip: () => void;
  onOpenSettings: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onFind: () => void;
  onSelectAll: () => void;
  onOpenCommandPalette: () => void;
  onToggleEditorMode: () => void;
  onToggleSymbolPalette: () => void;
  onToggleLogs: () => void;
  onToggleTheme: () => void;
  onOpenHotkeys: () => void;
  onOpenLegal: () => void;
}

export const MenuBar: React.FC<MenuBarProps> = ({
  openMenu,
  canEdit,
  pdfUrl,
  prefs,
  resolvedTheme,
  onSetOpenMenu,
  onNewFile,
  onImportZip,
  onOpenHistory,
  onOpenWordCount,
  onDownloadSourceZip,
  onOpenSettings,
  onUndo,
  onRedo,
  onFind,
  onSelectAll,
  onOpenCommandPalette,
  onToggleEditorMode,
  onToggleSymbolPalette,
  onToggleLogs,
  onToggleTheme,
  onOpenHotkeys,
  onOpenLegal,
}) => {
  const { t } = useI18n();

  const hoverSwitch = (target: OpenMenu) => {
    if (openMenu !== null && openMenu !== target) onSetOpenMenu(target);
  };

  return (
    <div className="ide-redesign-toolbar-menu-bar align-items-center">
      {/* FILE */}
      <div className="dropdown position-relative">
        <button
          type="button"
          className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-dropdown-toggle-subdued"
          onClick={() => onSetOpenMenu((m) => (m === 'file' ? null : 'file'))}
          onMouseEnter={() => hoverSwitch('file')}
        >
          File
        </button>
        {openMenu === 'file' && (
          <ul className="dropdown-menu show shadow" style={{ top: '100%', left: 0, zIndex: 1060, minWidth: '230px' }}>
            <li>
              <button
                type="button"
                className="dropdown-item"
                disabled={!canEdit}
                onClick={() => {
                  onSetOpenMenu(null);
                  onNewFile();
                }}
              >
                {t('tree.newFile')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item"
                disabled={!canEdit}
                onClick={() => {
                  onSetOpenMenu(null);
                  onImportZip();
                }}
              >
                {t('ide.importZip')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onOpenHistory();
                }}
              >
                {t('ide.history')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onOpenWordCount();
                }}
              >
                {t('ide.wordCount')}
              </button>
            </li>
            <li>
              <hr className="dropdown-divider" />
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onDownloadSourceZip();
                }}
              >
                {t('ide.downloadSourceZip')}
              </button>
            </li>
            <li>
              {pdfUrl ? (
                <a
                  className="dropdown-item"
                  href={pdfUrl}
                  download="output.pdf"
                  onClick={() => onSetOpenMenu(null)}
                >
                  {t('ide.downloadPdf')}
                </a>
              ) : (
                <button type="button" className="dropdown-item" disabled>
                  {t('ide.downloadPdf')}
                </button>
              )}
            </li>
            <li>
              <hr className="dropdown-divider" />
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onOpenSettings();
                }}
              >
                {t('ide.settings')}
              </button>
            </li>
          </ul>
        )}
      </div>

      {/* EDIT */}
      <div className="dropdown position-relative">
        <button
          type="button"
          className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-dropdown-toggle-subdued"
          onClick={() => onSetOpenMenu((m) => (m === 'edit' ? null : 'edit'))}
          onMouseEnter={() => hoverSwitch('edit')}
        >
          Edit
        </button>
        {openMenu === 'edit' && (
          <ul className="dropdown-menu show shadow" style={{ top: '100%', left: 0, zIndex: 1060, minWidth: '190px' }}>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onUndo();
                }}
              >
                {t('editor.undo')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onRedo();
                }}
              >
                {t('editor.redo')}
              </button>
            </li>
            <li>
              <hr className="dropdown-divider" />
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onFind();
                }}
              >
                {t('editor.toggleSearch')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onSelectAll();
                }}
              >
                Select all
              </button>
            </li>
          </ul>
        )}
      </div>

      {/* VIEW */}
      <div className="dropdown position-relative">
        <button
          type="button"
          className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-dropdown-toggle-subdued"
          onClick={() => onSetOpenMenu((m) => (m === 'view' ? null : 'view'))}
          onMouseEnter={() => hoverSwitch('view')}
        >
          View
        </button>
        {openMenu === 'view' && (
          <ul className="dropdown-menu show shadow" style={{ top: '100%', left: 0, zIndex: 1060, minWidth: '220px' }}>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onOpenCommandPalette();
                }}
              >
                {t('ide.commandPalette')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onToggleEditorMode();
                }}
              >
                {prefs.editorMode === 'visual' ? t('editor.codeEditor') : t('editor.visualEditor')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onToggleSymbolPalette();
                }}
              >
                {t('editor.symbolPalette')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onToggleLogs();
                }}
              >
                {t('pdf.viewLogs')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onToggleTheme();
                }}
              >
                {resolvedTheme === 'light' ? t('settings.themeDark') : t('settings.themeLight')}
              </button>
            </li>
          </ul>
        )}
      </div>

      {/* HELP */}
      <div className="dropdown position-relative">
        <button
          type="button"
          className="btn ide-redesign-toolbar-button-subdued ide-redesign-toolbar-dropdown-toggle-subdued"
          onClick={() => onSetOpenMenu((m) => (m === 'help' ? null : 'help'))}
          onMouseEnter={() => hoverSwitch('help')}
        >
          Help
        </button>
        {openMenu === 'help' && (
          <ul className="dropdown-menu show shadow" style={{ top: '100%', left: 0, zIndex: 1060, minWidth: '200px' }}>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onOpenHotkeys();
                }}
              >
                {t('ide.hotkeys')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  onSetOpenMenu(null);
                  onOpenLegal();
                }}
              >
                {t('dash.aboutLicense')}
              </button>
            </li>
          </ul>
        )}
      </div>
    </div>
  );
};
