import React, { useMemo, useState } from 'react';
import {
  buildOutlineTree,
  type LatexOutlineItem,
  type LatexOutlineTreeNode,
} from '@texmesh/latex-core';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';

export interface OutlinePanelProps {
  items: LatexOutlineItem[];
  activeFilePath?: string | null;
  activeCursorLine?: number;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onJumpToItem: (item: LatexOutlineItem) => void;
  onSyncItemToPdf?: (item: LatexOutlineItem) => void;
}

export const OutlinePanel: React.FC<OutlinePanelProps> = ({
  items,
  activeFilePath,
  activeCursorLine = 1,
  collapsed: controlledCollapsed,
  onToggleCollapsed,
  onJumpToItem,
  onSyncItemToPdf,
}) => {
  const { t } = useI18n();
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const [collapsedNodes, setCollapsedNodes] = useState<Set<string>>(() => new Set());
  const collapsed = controlledCollapsed ?? internalCollapsed;

  const togglePanel = () => {
    if (onToggleCollapsed) onToggleCollapsed();
    else setInternalCollapsed((v) => !v);
  };

  const tree = useMemo(() => buildOutlineTree(items), [items]);

  // Determine active outline item matching the active file & closest heading <= cursorLine
  const activeKey = useMemo(() => {
    let best: LatexOutlineItem | null = null;
    for (const item of items) {
      if (item.filePath && activeFilePath && item.filePath !== activeFilePath) continue;
      if (item.line <= activeCursorLine) {
        best = item;
      }
    }
    return best ? `${best.filePath ?? ''}:${best.line}:${best.title}` : null;
  }, [items, activeFilePath, activeCursorLine]);

  const toggleNode = (key: string) => {
    setCollapsedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const renderBranch = (nodes: LatexOutlineTreeNode[], depth = 0): React.ReactNode => (
    <ul className={`outline-item-list mb-0 ${depth === 0 ? 'outline-item-list-root' : ''}`}>
      {nodes.map((node, idx) => {
        const key = `${node.filePath ?? ''}:${node.line}:${node.title}`;
        const hasChildren = node.children.length > 0;
        const isClosed = collapsedNodes.has(key);
        const isActive = key === activeKey;

        return (
          <li key={`${key}-${idx}`}>
            <div
              className="outline-item-row d-flex align-items-center"
              style={{
                paddingLeft: `${depth * 14}px`,
                backgroundColor: isActive ? 'var(--bg-accent-03)' : 'transparent',
                borderRadius: '4px',
              }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  className="btn btn-sm p-0 border-0 bg-transparent d-inline-flex align-items-center me-1"
                  style={{ color: 'var(--content-secondary-themed)' }}
                  onClick={() => toggleNode(key)}
                >
                  <MaterialIcon
                    type={isClosed ? 'chevron_right' : 'expand_more'}
                    style={{ fontSize: '15px' }}
                  />
                </button>
              ) : (
                <span style={{ width: '19px', flexShrink: 0 }} />
              )}

              <button
                type="button"
                className="outline-item-link flex-grow-1 text-truncate"
                style={{
                  fontWeight: isActive ? 700 : 400,
                  color: isActive ? 'var(--green-70, #138a07)' : undefined,
                }}
                title={`${node.filePath ? `${node.filePath}:` : ''}L${node.line} — ${node.title}`}
                onClick={() => onJumpToItem(node)}
                onDoubleClick={() => onSyncItemToPdf?.(node)}
              >
                {node.title}
              </button>
            </div>
            {hasChildren && !isClosed && renderBranch(node.children, depth + 1)}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div
      className="outline-container border-top h-100"
      style={{ borderColor: 'var(--border-divider-themed)' }}
    >
      <div className="outline-pane h-100 d-flex flex-column">
        <div className="outline-header">
          <button
            type="button"
            className="outline-header-expand-collapse-btn"
            onClick={togglePanel}
          >
            <MaterialIcon
              type={collapsed ? 'keyboard_arrow_right' : 'keyboard_arrow_down'}
              style={{ fontSize: '18px', marginRight: '4px' }}
            />
            <span className="outline-header-name">{t('ide.outline')}</span>
          </button>
        </div>

        {!collapsed && (
          <div className="outline-body flex-grow-1 overflow-auto">
            {tree.length === 0 ? (
              <div className="outline-body-no-elements small text-muted py-3">—</div>
            ) : (
              renderBranch(tree, 0)
            )}
          </div>
        )}
      </div>
    </div>
  );
};
