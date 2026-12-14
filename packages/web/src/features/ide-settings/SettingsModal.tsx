import React, { useEffect, useState } from 'react';
import type { LatexCompiler, ProjectManifestEntry } from '@texmesh/protocol';
import {
  OVERLEAF_EDITOR_THEMES,
  type EditorFontFamily,
  type EditorLineHeight,
} from '../../overleaf/cm6-theme.js';
import type {
  EditorKeybindingMode,
  OverallThemeSetting,
  OverleafPreferences,
} from '../../overleaf/preferences.js';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { LanguageSelector, useI18n } from '../../texmesh/i18n/I18nContext.js';

export interface SettingsModalProps {
  prefs: OverleafPreferences;
  compiler: LatexCompiler;
  mainFile: string;
  texFiles: ProjectManifestEntry[];
  canEdit: boolean;
  onUpdatePrefs: (patch: Partial<OverleafPreferences>) => void;
  onChangeCompiler: (compiler: LatexCompiler) => void;
  onChangeMainFile: (mainFile: string) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  prefs,
  compiler,
  mainFile,
  texFiles,
  canEdit,
  onUpdatePrefs,
  onChangeCompiler,
  onChangeMainFile,
  onClose,
}) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<'project' | 'editor'>('editor');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0 d-flex align-items-center gap-2">
              <MaterialIcon type="settings" style={{ fontSize: '20px' }} />
              <span>{t('ide.settings')}</span>
            </h3>
            <button type="button" className="btn-close" aria-label={t('common.close')} onClick={onClose} />
          </div>

          <div className="modal-body p-0 d-flex" style={{ minHeight: '420px', maxHeight: '75vh' }}>
            <div
              className="border-end p-2 d-flex flex-column gap-1"
              style={{
                width: '200px',
                flexShrink: 0,
                backgroundColor: 'var(--bg-secondary-themed)',
                borderColor: 'var(--border-divider-themed)',
              }}
            >
              <button
                type="button"
                className={`btn btn-sm text-start d-flex align-items-center gap-2 border-0 ${
                  activeTab === 'project' ? 'btn-primary' : ''
                }`}
                style={
                  activeTab !== 'project'
                    ? { color: 'var(--content-primary-themed)', backgroundColor: 'transparent' }
                    : undefined
                }
                onClick={() => setActiveTab('project')}
              >
                <MaterialIcon type="folder_managed" style={{ fontSize: '18px' }} />
                <span>{t('settings.tabProject')}</span>
              </button>
              <button
                type="button"
                className={`btn btn-sm text-start d-flex align-items-center gap-2 border-0 ${
                  activeTab === 'editor' ? 'btn-primary' : ''
                }`}
                style={
                  activeTab !== 'editor'
                    ? { color: 'var(--content-primary-themed)', backgroundColor: 'transparent' }
                    : undefined
                }
                onClick={() => setActiveTab('editor')}
              >
                <MaterialIcon type="tune" style={{ fontSize: '18px' }} />
                <span>{t('settings.tabEditor')}</span>
              </button>
            </div>

            <div className="flex-grow-1 p-3 overflow-auto d-flex flex-column gap-3">
              {activeTab === 'project' ? (
                <>
                  <div className="row g-2 align-items-center">
                    <label className="col-5 col-form-label col-form-label-sm">
                      {t('settings.compiler')}
                    </label>
                    <div className="col-7">
                      <select
                        className="form-select form-select-sm"
                        value={compiler}
                        disabled={!canEdit}
                        onChange={(e) => onChangeCompiler(e.target.value as LatexCompiler)}
                      >
                        <option value="pdflatex">pdfLaTeX</option>
                        <option value="xelatex">XeLaTeX</option>
                        <option value="lualatex">LuaLaTeX</option>
                      </select>
                    </div>
                  </div>
                  <div className="row g-2 align-items-center">
                    <label className="col-5 col-form-label col-form-label-sm">
                      {t('settings.mainDoc')}
                    </label>
                    <div className="col-7">
                      <select
                        className="form-select form-select-sm"
                        value={mainFile}
                        disabled={!canEdit}
                        onChange={(e) => onChangeMainFile(e.target.value)}
                      >
                        {texFiles.map((f) => (
                          <option key={f.fileId} value={f.path}>
                            {f.path}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="form-check form-switch">
                    <input
                      id="pref-auto-compile"
                      type="checkbox"
                      className="form-check-input"
                      checked={prefs.autoCompile}
                      onChange={(e) => onUpdatePrefs({ autoCompile: e.target.checked })}
                    />
                    <label htmlFor="pref-auto-compile" className="form-check-label small">
                      {t('pdf.autoCompile')}
                    </label>
                  </div>
                  <div className="form-check form-switch">
                    <input
                      id="pref-compile-draft"
                      type="checkbox"
                      className="form-check-input"
                      checked={prefs.compileDraft}
                      onChange={(e) => onUpdatePrefs({ compileDraft: e.target.checked })}
                    />
                    <label htmlFor="pref-compile-draft" className="form-check-label small">
                      {t('pdf.compileModeFast')}
                    </label>
                  </div>
                  <div className="form-check form-switch">
                    <input
                      id="pref-stop-first-error"
                      type="checkbox"
                      className="form-check-input"
                      checked={prefs.stopOnFirstError}
                      onChange={(e) => onUpdatePrefs({ stopOnFirstError: e.target.checked })}
                    />
                    <label htmlFor="pref-stop-first-error" className="form-check-label small">
                      {t('pdf.stopOnFirstError')}
                    </label>
                  </div>
                </>
              ) : (
                <>
                  <div className="row g-2 align-items-center">
                    <label className="col-5 col-form-label col-form-label-sm">
                      {t('common.language')}
                    </label>
                    <div className="col-7">
                      <LanguageSelector variant="subtle" align="left" />
                    </div>
                  </div>

                  <div className="row g-2 align-items-center">
                    <label className="col-5 col-form-label col-form-label-sm">
                      {t('settings.overallTheme')}
                    </label>
                    <div className="col-7">
                      <select
                        className="form-select form-select-sm"
                        value={prefs.overallTheme}
                        onChange={(e) => {
                          const next = e.target.value as OverallThemeSetting;
                          onUpdatePrefs({
                            overallTheme: next,
                            editorThemeId:
                              next === 'dark' && prefs.editorThemeId === 'overleaf'
                                ? 'overleaf_dark'
                                : next === 'light' && prefs.editorThemeId === 'overleaf_dark'
                                  ? 'overleaf'
                                  : prefs.editorThemeId,
                          });
                        }}
                      >
                        <option value="system">{t('settings.themeSystem')}</option>
                        <option value="light">{t('settings.themeLight')}</option>
                        <option value="dark">{t('settings.themeDark')}</option>
                      </select>
                    </div>
                  </div>

                  <div className="row g-2 align-items-center">
                    <label className="col-5 col-form-label col-form-label-sm">
                      {t('settings.editorTheme')}
                    </label>
                    <div className="col-7">
                      <select
                        className="form-select form-select-sm"
                        value={prefs.editorThemeId}
                        onChange={(e) => onUpdatePrefs({ editorThemeId: e.target.value })}
                      >
                        {OVERLEAF_EDITOR_THEMES.map((th) => (
                          <option key={th.id} value={th.id}>
                            {th.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="row g-2 align-items-center">
                    <label className="col-5 col-form-label col-form-label-sm">
                      {t('settings.keybindings')}
                    </label>
                    <div className="col-7">
                      <select
                        className="form-select form-select-sm"
                        value={prefs.keybindings}
                        onChange={(e) =>
                          onUpdatePrefs({ keybindings: e.target.value as EditorKeybindingMode })
                        }
                      >
                        <option value="default">Default (Standard)</option>
                        <option value="vim">Vim</option>
                        <option value="emacs">Emacs</option>
                      </select>
                    </div>
                  </div>

                  <div className="row g-2 align-items-center">
                    <label className="col-5 col-form-label col-form-label-sm">
                      {t('settings.fontFamily')}
                    </label>
                    <div className="col-7">
                      <select
                        className="form-select form-select-sm"
                        value={prefs.fontFamily}
                        onChange={(e) =>
                          onUpdatePrefs({ fontFamily: e.target.value as EditorFontFamily })
                        }
                      >
                        <option value="monaco">Monaco / Consolas</option>
                        <option value="lucida">Lucida / Source Code Pro</option>
                        <option value="opendyslexicmono">OpenDyslexic Mono</option>
                      </select>
                    </div>
                  </div>

                  <div className="row g-2 align-items-center">
                    <label className="col-5 col-form-label col-form-label-sm">
                      {t('settings.fontSize')} / {t('settings.lineHeight')}
                    </label>
                    <div className="col-3">
                      <select
                        className="form-select form-select-sm"
                        value={prefs.fontSize}
                        onChange={(e) => onUpdatePrefs({ fontSize: Number(e.target.value) })}
                      >
                        {[10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24].map((sz) => (
                          <option key={sz} value={sz}>
                            {sz}px
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-4">
                      <select
                        className="form-select form-select-sm"
                        value={prefs.lineHeight}
                        onChange={(e) =>
                          onUpdatePrefs({ lineHeight: e.target.value as EditorLineHeight })
                        }
                      >
                        <option value="compact">Compact</option>
                        <option value="normal">Normal</option>
                        <option value="wide">Wide</option>
                      </select>
                    </div>
                  </div>

                  <hr className="my-1" />

                  <div className="d-flex flex-column gap-2">
                    <div className="form-check form-switch">
                      <input
                        id="pref-word-wrap"
                        type="checkbox"
                        className="form-check-input"
                        checked={prefs.wordWrap}
                        onChange={(e) => onUpdatePrefs({ wordWrap: e.target.checked })}
                      />
                      <label htmlFor="pref-word-wrap" className="form-check-label small">
                        {t('settings.wordWrap')}
                      </label>
                    </div>
                    <div className="form-check form-switch">
                      <input
                        id="pref-auto-brackets"
                        type="checkbox"
                        className="form-check-input"
                        checked={prefs.autoCloseBrackets}
                        onChange={(e) => onUpdatePrefs({ autoCloseBrackets: e.target.checked })}
                      />
                      <label htmlFor="pref-auto-brackets" className="form-check-label small">
                        {t('settings.autoCloseBrackets')}
                      </label>
                    </div>
                    <div className="form-check form-switch">
                      <input
                        id="pref-editor-toolbar"
                        type="checkbox"
                        className="form-check-input"
                        checked={prefs.showEditorToolbar}
                        onChange={(e) => onUpdatePrefs({ showEditorToolbar: e.target.checked })}
                      />
                      <label htmlFor="pref-editor-toolbar" className="form-check-label small">
                        {t('settings.showToolbar')}
                      </label>
                    </div>
                    <div className="form-check form-switch">
                      <input
                        id="pref-breadcrumbs"
                        type="checkbox"
                        className="form-check-input"
                        checked={prefs.showBreadcrumbs}
                        onChange={(e) => onUpdatePrefs({ showBreadcrumbs: e.target.checked })}
                      />
                      <label htmlFor="pref-breadcrumbs" className="form-check-label small">
                        {t('settings.showBreadcrumbs')}
                      </label>
                    </div>
                    <div className="form-check form-switch">
                      <input
                        id="pref-linter"
                        type="checkbox"
                        className="form-check-input"
                        checked={prefs.enableLinter}
                        onChange={(e) => onUpdatePrefs({ enableLinter: e.target.checked })}
                      />
                      <label htmlFor="pref-linter" className="form-check-label small">
                        {t('settings.enableLinter')}
                      </label>
                    </div>
                    <div className="form-check form-switch">
                      <input
                        id="pref-eq-preview"
                        type="checkbox"
                        className="form-check-input"
                        checked={prefs.enableEquationPreview}
                        onChange={(e) =>
                          onUpdatePrefs({ enableEquationPreview: e.target.checked })
                        }
                      />
                      <label htmlFor="pref-eq-preview" className="form-check-label small">
                        {t('settings.enableEquationPreview')}
                      </label>
                    </div>
                    <div className="form-check form-switch">
                      <input
                        id="pref-floating-menu"
                        type="checkbox"
                        className="form-check-input"
                        checked={prefs.enableFloatingMenu}
                        onChange={(e) => onUpdatePrefs({ enableFloatingMenu: e.target.checked })}
                      />
                      <label htmlFor="pref-floating-menu" className="form-check-label small">
                        {t('settings.enableFloatingMenu')}
                      </label>
                    </div>
                    <div className="form-check form-switch">
                      <input
                        id="pref-pdf-dark"
                        type="checkbox"
                        className="form-check-input"
                        checked={prefs.pdfDarkMode}
                        onChange={(e) => onUpdatePrefs({ pdfDarkMode: e.target.checked })}
                      />
                      <label htmlFor="pref-pdf-dark" className="form-check-label small">
                        {t('settings.pdfDarkMode')}
                      </label>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
              {t('common.done')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
