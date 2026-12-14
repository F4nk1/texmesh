import React, { useMemo } from 'react';
import classNames from 'classnames';
import type { ProjectManifestEntry } from '@texmesh/protocol';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export interface EditorTabsProps {
  openTabEntries: ProjectManifestEntry[];
  activeFileId: string | null;
  tabCtxMenu: { fileId: string; x: number; y: number } | null;
  onSelectFile: (entry: ProjectManifestEntry) => void;
  onCloseTab: (fileId: string) => void;
  onCloseOthers: (keepFileId: string) => void;
  onSetTabCtxMenu: (menu: { fileId: string; x: number; y: number } | null) => void;
}

export const EditorTabs: React.FC<EditorTabsProps> = ({
  openTabEntries,
  activeFileId,
  tabCtxMenu,
  onSelectFile,
  onCloseTab,
  onCloseOthers,
  onSetTabCtxMenu,
}) => {
  const { t } = useI18n();

  const basenameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tab of openTabEntries) {
      const base = tab.path.split('/').pop() ?? tab.path;
      counts.set(base, (counts.get(base) ?? 0) + 1);
    }
    return counts;
  }, [openTabEntries]);

  if (openTabEntries.length === 0) return null;

  return (
    <>
      <div
        className="editor-tabs-container d-flex align-items-center overflow-auto border-bottom px-1"
        role="tablist"
        style={{
          height: '32px',
          flexShrink: 0,
          backgroundColor: 'var(--bg-secondary-themed)',
          borderColor: 'var(--border-divider-themed)',
          gap: '2px',
        }}
      >
        {openTabEntries.map((tab) => {
          const selected = tab.fileId === activeFileId;
          const baseName = tab.path.split('/').pop() ?? tab.path;
          const needsDisambig = (basenameCounts.get(baseName) ?? 0) > 1;
          const parentHint = needsDisambig ? tab.path.split('/').slice(-2, -1)[0] : null;

          return (
            <div
              key={tab.fileId}
              role="tab"
              aria-selected={selected}
              title={tab.path}
              className={classNames(
                'editor-file-tab d-inline-flex align-items-center gap-1 px-2 rounded-top small',
                { active: selected }
              )}
              style={{
                height: '28px',
                marginTop: '4px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                fontSize: '12px',
                backgroundColor: selected ? 'var(--bg-primary-themed)' : 'transparent',
                color: selected
                  ? 'var(--content-primary-themed)'
                  : 'var(--content-secondary-themed)',
                borderTop: selected ? '2px solid var(--green-60)' : '2px solid transparent',
                fontWeight: selected ? 600 : 400,
              }}
              onClick={() => onSelectFile(tab)}
              onMouseDown={(e) => {
                if (e.button === 1 && openTabEntries.length > 1) {
                  e.preventDefault();
                  onCloseTab(tab.fileId);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                onSetTabCtxMenu({ fileId: tab.fileId, x: e.clientX, y: e.clientY });
              }}
            >
              <MaterialIcon
                type={
                  tab.kind === 'blob'
                    ? tab.path.toLowerCase().endsWith('.pdf')
                      ? 'picture_as_pdf'
                      : 'image'
                    : 'description'
                }
                style={{ fontSize: '14px' }}
              />
              <span>{baseName}</span>
              {parentHint && (
                <span className="text-muted" style={{ fontSize: '10px' }}>
                  ({parentHint})
                </span>
              )}
              {openTabEntries.length > 1 && (
                <button
                  type="button"
                  className="btn btn-sm p-0 border-0 bg-transparent d-inline-flex align-items-center ms-1"
                  style={{ color: 'inherit', opacity: 0.7 }}
                  aria-label={`Close ${baseName}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(tab.fileId);
                  }}
                >
                  <MaterialIcon type="close" style={{ fontSize: '14px' }} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {tabCtxMenu && (
        <ul
          className="dropdown-menu show shadow"
          style={{
            position: 'fixed',
            top: `${tabCtxMenu.y}px`,
            left: `${tabCtxMenu.x}px`,
            zIndex: 1080,
            minWidth: '160px',
          }}
        >
          <li>
            <button
              type="button"
              className="dropdown-item"
              onClick={() => {
                onCloseTab(tabCtxMenu.fileId);
                onSetTabCtxMenu(null);
              }}
            >
              {t('common.close')}
            </button>
          </li>
          <li>
            <button
              type="button"
              className="dropdown-item"
              onClick={() => {
                onCloseOthers(tabCtxMenu.fileId);
                onSetTabCtxMenu(null);
              }}
            >
              Close others
            </button>
          </li>
        </ul>
      )}
    </>
  );
};
