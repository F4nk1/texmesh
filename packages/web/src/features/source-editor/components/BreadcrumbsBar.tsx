import React from 'react';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';

export const BreadcrumbsBar: React.FC<{
  filePath: string;
  breadcrumbs: Array<{ title: string; line: number }>;
  onJumpToLine: (line: number) => void;
}> = ({ filePath, breadcrumbs, onJumpToLine }) => (
  <div
    className="d-flex align-items-center gap-1 px-2 border-bottom text-muted text-truncate"
    style={{
      height: '22px',
      fontSize: '11px',
      backgroundColor: 'var(--bg-primary-themed)',
      borderColor: 'var(--border-divider-themed)',
      flexShrink: 0,
    }}
  >
    <span className="fw-medium">{filePath}</span>
    {breadcrumbs.map((b, i) => (
      <React.Fragment key={`${b.line}-${i}`}>
        <MaterialIcon type="chevron_right" style={{ fontSize: '14px', opacity: 0.6 }} />
        <button
          type="button"
          className="btn btn-link btn-sm p-0 text-decoration-none text-muted"
          style={{ fontSize: '11px' }}
          onClick={() => onJumpToLine(b.line)}
        >
          {b.title}
        </button>
      </React.Fragment>
    ))}
  </div>
);
