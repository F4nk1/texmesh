import React, { useState } from 'react';
import classNames from 'classnames';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export interface CompileButtonProps {
  compiling: boolean;
  canEdit: boolean;
  autoCompile: boolean;
  compileDraft: boolean;
  stopOnFirstError: boolean;
  hasUncompiledChanges: boolean;
  onCompile: (opts?: { forceFull?: boolean; draft?: boolean; stopOnFirstError?: boolean }) => void;
  onStopCompile?: () => void;
  onToggleAutoCompile: (enabled: boolean) => void;
  onToggleCompileDraft?: (draft: boolean) => void;
  onToggleStopOnFirstError?: (stop: boolean) => void;
}

export const CompileButton: React.FC<CompileButtonProps> = ({
  compiling,
  canEdit,
  autoCompile,
  compileDraft,
  stopOnFirstError,
  hasUncompiledChanges,
  onCompile,
  onStopCompile,
  onToggleAutoCompile,
  onToggleCompileDraft,
  onToggleStopOnFirstError,
}) => {
  const { t } = useI18n();
  const [showMenu, setShowMenu] = useState(false);

  return (
    <div className="btn-group compile-button-group dropdown position-relative">
      {compiling && onStopCompile ? (
        <button
          type="button"
          className="btn btn-danger btn-sm align-items-center py-0 px-3 compile-button d-inline-flex gap-1"
          title={t('pdf.stopCompile')}
          onClick={onStopCompile}
        >
          <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" />
          <span>{t('pdf.stopCompile')}</span>
        </button>
      ) : (
        <button
          type="button"
          disabled={!canEdit || compiling}
          className={classNames(
            'btn btn-primary btn-sm align-items-center py-0 px-3 compile-button d-inline-flex gap-1',
            { 'btn-striped-animated': hasUncompiledChanges && !compiling }
          )}
          title={`${t('pdf.recompile')} (Ctrl + Enter)`}
          onClick={() => onCompile({ forceFull: false, draft: compileDraft, stopOnFirstError })}
        >
          {compiling ? (
            <>
              <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" />
              <span>{t('pdf.compiling')}</span>
            </>
          ) : (
            <>
              <MaterialIcon type="refresh" style={{ fontSize: '16px' }} />
              <span>{t('pdf.recompile')}</span>
            </>
          )}
        </button>
      )}

      <button
        type="button"
        disabled={!canEdit}
        className="btn btn-primary btn-sm dropdown-toggle dropdown-toggle-split compile-dropdown-toggle"
        aria-label="Compile options"
        onClick={() => setShowMenu((v) => !v)}
      />

      {showMenu && (
        <>
          <div className="ol-dropdown-backdrop" onClick={() => setShowMenu(false)} />
          <ul
            className="dropdown-menu show shadow"
            style={{ top: '100%', left: 0, zIndex: 1060, minWidth: '250px' }}
          >
            <li>
              <h6 className="dropdown-header">{t('pdf.autoCompile')}</h6>
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item d-flex justify-content-between align-items-center"
                onClick={() => {
                  onToggleAutoCompile(!autoCompile);
                  setShowMenu(false);
                }}
              >
                <span>{t('pdf.autoCompile')}</span>
                <span className={`badge ${autoCompile ? 'text-bg-success' : 'text-bg-secondary'}`}>
                  {autoCompile ? 'ON' : 'OFF'}
                </span>
              </button>
            </li>

            {onToggleCompileDraft && (
              <>
                <li>
                  <hr className="dropdown-divider" />
                </li>
                <li>
                  <button
                    type="button"
                    className="dropdown-item d-flex justify-content-between align-items-center"
                    onClick={() => {
                      onToggleCompileDraft(false);
                      setShowMenu(false);
                    }}
                  >
                    <span>{t('pdf.compileModeNormal')}</span>
                    {!compileDraft && <MaterialIcon type="check" style={{ fontSize: '16px' }} />}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="dropdown-item d-flex justify-content-between align-items-center"
                    onClick={() => {
                      onToggleCompileDraft(true);
                      setShowMenu(false);
                    }}
                  >
                    <span>{t('pdf.compileModeFast')}</span>
                    {compileDraft && <MaterialIcon type="check" style={{ fontSize: '16px' }} />}
                  </button>
                </li>
              </>
            )}

            {onToggleStopOnFirstError && (
              <>
                <li>
                  <hr className="dropdown-divider" />
                </li>
                <li>
                  <button
                    type="button"
                    className="dropdown-item d-flex justify-content-between align-items-center"
                    onClick={() => {
                      onToggleStopOnFirstError(!stopOnFirstError);
                      setShowMenu(false);
                    }}
                  >
                    <span>{t('pdf.stopOnFirstError')}</span>
                    {stopOnFirstError && <MaterialIcon type="check" style={{ fontSize: '16px' }} />}
                  </button>
                </li>
              </>
            )}

            <li>
              <hr className="dropdown-divider" />
            </li>
            <li>
              <button
                type="button"
                className="dropdown-item d-flex align-items-center gap-2"
                disabled={compiling}
                onClick={() => {
                  setShowMenu(false);
                  onCompile({ forceFull: true, draft: false, stopOnFirstError });
                }}
              >
                <MaterialIcon type="restart_alt" style={{ fontSize: '16px' }} />
                <span>{t('pdf.recompileFromScratch')}</span>
              </button>
            </li>
            {compiling && onStopCompile && (
              <li>
                <button
                  type="button"
                  className="dropdown-item text-danger d-flex align-items-center gap-2"
                  onClick={() => {
                    setShowMenu(false);
                    onStopCompile();
                  }}
                >
                  <MaterialIcon type="stop_circle" style={{ fontSize: '16px' }} />
                  <span>{t('pdf.stopCompile')}</span>
                </button>
              </li>
            )}
          </ul>
        </>
      )}
    </div>
  );
};
