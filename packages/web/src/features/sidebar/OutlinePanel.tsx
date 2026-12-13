import React, { useState } from 'react';
import type { LatexOutlineItem } from '@texmesh/latex-core';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';

export interface OutlinePanelProps {
  items: LatexOutlineItem[];
  onJumpToLine: (line: number) => void;
}

export const OutlinePanel: React.FC<OutlinePanelProps> = ({ items, onJumpToLine }) => {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="outline-container border-top" style={{ borderColor: 'var(--border-divider-themed)' }}>
      <div className="outline-pane">
        <div className="outline-header">
          <button
            type="button"
            className="outline-header-expand-collapse-btn"
            onClick={() => setCollapsed((v) => !v)}
          >
            <MaterialIcon
              type={collapsed ? 'keyboard_arrow_right' : 'keyboard_arrow_down'}
              style={{ fontSize: '18px', marginRight: '4px' }}
            />
            <span className="outline-header-name">File outline</span>
          </button>
        </div>

        {!collapsed && (
          <div className="outline-body flex-grow-1">
            {items.length === 0 ? (
              <div className="outline-body-no-elements small text-muted py-3">
                No sections found in this file.
              </div>
            ) : (
              <ul className="outline-item-list outline-item-list-root mb-0">
                {items.map((item, idx) => (
                  <li
                    key={`${item.line}-${idx}`}
                    className="outline-item-row"
                    style={{ paddingLeft: `${Math.max(0, item.level - 1) * 14}px` }}
                  >
                    <button
                      type="button"
                      className="outline-item-link"
                      title={`Line ${item.line}: ${item.title}`}
                      onClick={() => onJumpToLine(item.line)}
                    >
                      {item.title}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
