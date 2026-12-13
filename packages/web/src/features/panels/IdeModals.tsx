import React from 'react';
import type { LatexCompiler, ProjectManifestEntry } from '@texmesh/protocol';
import {
  OVERLEAF_EDITOR_THEMES,
  type EditorFontFamily,
  type EditorLineHeight,
  type OverallTheme,
} from '../../overleaf/cm6-theme.js';
import type { OverleafPreferences } from '../../overleaf/preferences.js';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';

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
  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0">Settings</h3>
            <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
          </div>
          <div className="modal-body d-flex flex-column gap-3" style={{ maxHeight: '75vh', overflowY: 'auto' }}>
            {/* Project Settings */}
            <div>
              <h4 className="h6 fw-bold mb-2">Project settings</h4>
              <div className="row g-2 align-items-center mb-2">
                <label className="col-5 col-form-label col-form-label-sm">Compiler</label>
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
                <label className="col-5 col-form-label col-form-label-sm">Main document</label>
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
            </div>

            <hr className="my-1" />

            {/* Editor & Appearance Settings (Overleaf native options) */}
            <div>
              <h4 className="h6 fw-bold mb-2">Editor settings</h4>

              <div className="row g-2 align-items-center mb-2">
                <label className="col-5 col-form-label col-form-label-sm">Overall theme</label>
                <div className="col-7">
                  <select
                    className="form-select form-select-sm"
                    value={prefs.overallTheme}
                    onChange={(e) => {
                      const next = e.target.value as OverallTheme;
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
                    <option value="light">Light (Default)</option>
                    <option value="dark">Dark</option>
                  </select>
                </div>
              </div>

              <div className="row g-2 align-items-center mb-2">
                <label className="col-5 col-form-label col-form-label-sm">Editor theme</label>
                <div className="col-7">
                  <select
                    className="form-select form-select-sm"
                    value={prefs.editorThemeId}
                    onChange={(e) => onUpdatePrefs({ editorThemeId: e.target.value })}
                  >
                    {OVERLEAF_EDITOR_THEMES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="row g-2 align-items-center mb-2">
                <label className="col-5 col-form-label col-form-label-sm">Font family</label>
                <div className="col-7">
                  <select
                    className="form-select form-select-sm"
                    value={prefs.fontFamily}
                    onChange={(e) => onUpdatePrefs({ fontFamily: e.target.value as EditorFontFamily })}
                  >
                    <option value="monaco">Monaco / Consolas</option>
                    <option value="lucida">Lucida / Source Code Pro</option>
                    <option value="opendyslexicmono">OpenDyslexic Mono</option>
                  </select>
                </div>
              </div>

              <div className="row g-2 align-items-center mb-2">
                <label className="col-5 col-form-label col-form-label-sm">Font size</label>
                <div className="col-7">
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
              </div>

              <div className="row g-2 align-items-center mb-3">
                <label className="col-5 col-form-label col-form-label-sm">Line height</label>
                <div className="col-7">
                  <select
                    className="form-select form-select-sm"
                    value={prefs.lineHeight}
                    onChange={(e) => onUpdatePrefs({ lineHeight: e.target.value as EditorLineHeight })}
                  >
                    <option value="compact">Compact</option>
                    <option value="normal">Normal</option>
                    <option value="wide">Wide</option>
                  </select>
                </div>
              </div>

              <div className="form-check form-switch mb-2">
                <input
                  id="pref-word-wrap"
                  type="checkbox"
                  className="form-check-input"
                  checked={prefs.wordWrap}
                  onChange={(e) => onUpdatePrefs({ wordWrap: e.target.checked })}
                />
                <label htmlFor="pref-word-wrap" className="form-check-label small">
                  Word wrap
                </label>
              </div>

              <div className="form-check form-switch mb-2">
                <input
                  id="pref-auto-brackets"
                  type="checkbox"
                  className="form-check-input"
                  checked={prefs.autoCloseBrackets}
                  onChange={(e) => onUpdatePrefs({ autoCloseBrackets: e.target.checked })}
                />
                <label htmlFor="pref-auto-brackets" className="form-check-label small">
                  Auto-close brackets
                </label>
              </div>

              <div className="form-check form-switch mb-2">
                <input
                  id="pref-editor-toolbar"
                  type="checkbox"
                  className="form-check-input"
                  checked={prefs.showEditorToolbar}
                  onChange={(e) => onUpdatePrefs({ showEditorToolbar: e.target.checked })}
                />
                <label htmlFor="pref-editor-toolbar" className="form-check-label small">
                  Show formatting toolbar
                </label>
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
                  Auto compile on edit
                </label>
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const HotkeysModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const shortcuts = [
    { key: 'Ctrl + Enter / Ctrl + S', desc: 'Recompile PDF' },
    { key: 'Ctrl + B', desc: 'Bold (\\textbf{...})' },
    { key: 'Ctrl + I', desc: 'Italic (\\textit{...})' },
    { key: 'Ctrl + F', desc: 'Find and replace in current file' },
    { key: 'Ctrl + Z / Ctrl + Y', desc: 'Undo / Redo' },
    { key: 'Double-click PDF', desc: 'SyncTeX jump from PDF to LaTeX source' },
  ];
  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0 d-flex align-items-center gap-2">
              <MaterialIcon type="keyboard" style={{ fontSize: '20px' }} />
              Keyboard shortcuts
            </h3>
            <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
          </div>
          <div className="modal-body">
            <table className="table table-sm mb-0">
              <tbody>
                {shortcuts.map((s) => (
                  <tr key={s.key}>
                    <td>
                      <kbd>{s.key}</kbd>
                    </td>
                    <td>{s.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const WordCountModal: React.FC<{
  sourceText: string;
  fileName: string;
  onClose: () => void;
}> = ({ sourceText, fileName, onClose }) => {
  const stripped = sourceText
    .replace(/%.*$/gm, '')
    .replace(/\\[a-zA-Z]+\*?(\[[^\]]*\])?/g, ' ')
    .replace(/[{}[\]$\\]/g, ' ');
  const words = stripped.trim() ? stripped.trim().split(/\s+/).length : 0;
  const headers = (sourceText.match(/\\(sub)*section\*?\{/g) ?? []).length;
  const equations =
    (sourceText.match(/\\begin\{(equation|align|gather)\*?\}/g) ?? []).length +
    (sourceText.match(/\$\$[\s\S]*?\$\$/g) ?? []).length;

  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-sm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0">Word count</h3>
            <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
          </div>
          <div className="modal-body">
            <p className="small text-muted mb-2">
              Document: <code>{fileName}</code>
            </p>
            <dl className="row mb-0 small">
              <dt className="col-7">Words in text</dt>
              <dd className="col-5 text-end fw-semibold">{words}</dd>
              <dt className="col-7">Headers / Sections</dt>
              <dd className="col-5 text-end fw-semibold">{headers}</dd>
              <dt className="col-7">Display equations</dt>
              <dd className="col-5 text-end fw-semibold">{equations}</dd>
              <dt className="col-7">Characters (raw)</dt>
              <dd className="col-5 text-end fw-semibold">{sourceText.length}</dd>
            </dl>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const AboutLegalModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  return (
    <div className="ol-modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal-dialog modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <h3 className="modal-title h5 mb-0 d-flex align-items-center gap-2">
              <img
                src="/favicon.svg"
                alt="TeXMesh"
                style={{ width: '22px', height: '22px' }}
              />
              <span>About TeXMesh &amp; License</span>
            </h3>
            <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
          </div>
          <div className="modal-body d-flex flex-column gap-3 small">
            <div className="d-flex align-items-center gap-3">
              <img
                src="/texmesh-icon.jpg"
                alt="TeXMesh emblem"
                className="rounded border"
                style={{ width: '64px', height: '64px', objectFit: 'cover' }}
              />
              <div>
                <div className="fw-bold fs-6">TeXMesh</div>
                <div className="text-muted">
                  Local-First Collaborative LaTeX · Dynamic N-Host Pool
                </div>
                <div className="text-muted" style={{ fontSize: '12px' }}>
                  Licensed under GNU Affero General Public License v3.0 (AGPL-3.0)
                </div>
              </div>
            </div>

            <div
              className="p-3 rounded border"
              style={{
                backgroundColor: 'var(--bg-secondary-themed)',
                borderColor: 'var(--border-primary-themed)',
              }}
            >
              <div className="fw-semibold mb-1">Fork &amp; Modification Notice (AGPLv3 §5)</div>
              <p className="mb-0">
                TeXMesh is a modified, independent open-source derivative based on{' '}
                <a
                  href="https://github.com/overleaf/overleaf"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Overleaf Community Edition
                </a>{' '}
                (copyright Overleaf / ShareLaTeX contributors, licensed under GNU AGPL-3.0). Modified
                in 2026 by the TeXMesh maintainers to replace the microservice backend with a
                Local-First Yjs CRDT + SQLite WAL architecture, Cloudflare D1 leader election, and
                sandboxed delegated LaTeX compilation.
              </p>
            </div>

            <div
              className="p-3 rounded border"
              style={{
                backgroundColor: 'var(--bg-secondary-themed)',
                borderColor: 'var(--border-primary-themed)',
              }}
            >
              <div className="fw-semibold mb-1">Corresponding Source Code (AGPLv3 §13)</div>
              <p className="mb-2">
                In compliance with Section 13 of the GNU AGPLv3, the complete corresponding source
                code of this running application, license text, and attribution notices are freely
                available:
              </p>
              <div className="d-flex flex-wrap gap-2">
                <a
                  href="https://github.com/F4nk1/texmesh"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-outline-primary btn-sm"
                >
                  Source Repository (GitHub)
                </a>
                <a
                  href="https://github.com/F4nk1/texmesh/blob/main/LICENSE"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-outline-secondary btn-sm"
                >
                  GNU AGPL-3.0 License
                </a>
                <a
                  href="https://github.com/F4nk1/texmesh/blob/main/NOTICE.md"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-outline-secondary btn-sm"
                >
                  NOTICE &amp; Attributions
                </a>
              </div>
            </div>

            <div className="text-muted" style={{ fontSize: '12px' }}>
              <strong>Trademark Disclaimer:</strong> TeXMesh is an independent community fork and is{' '}
              <strong>not</strong> affiliated with, sponsored by, or endorsed by Overleaf or Digital
              Science. &ldquo;Overleaf&rdquo; and the Overleaf logo are trademarks of their
              respective owners.
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
