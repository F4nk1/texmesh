import React from 'react';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';

export interface EditorFloatingMenuProps {
  top: number;
  left: number;
  onAddComment?: () => void;
  onBold: () => void;
  onItalic: () => void;
  onInlineMath: () => void;
  onDismiss: () => void;
}

export const EditorFloatingMenu: React.FC<EditorFloatingMenuProps> = ({
  top,
  left,
  onAddComment,
  onBold,
  onItalic,
  onInlineMath,
  onDismiss,
}) => {
  const { t } = useI18n();

  return (
    <div
      className="editor-floating-menu editor-floating-menu-visible flex-row"
      style={{
        position: 'absolute',
        top: `${top}px`,
        left: `${left}px`,
        zIndex: 40,
      }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {onAddComment && (
        <button
          type="button"
          className="editor-floating-menu-button"
          title={t('editor.addComment')}
          onClick={() => {
            onDismiss();
            onAddComment();
          }}
        >
          <MaterialIcon type="add_comment" style={{ fontSize: '16px' }} />
        </button>
      )}
      <button
        type="button"
        className="editor-floating-menu-button"
        title={t('editor.bold')}
        onClick={onBold}
      >
        <MaterialIcon type="format_bold" style={{ fontSize: '16px' }} />
      </button>
      <button
        type="button"
        className="editor-floating-menu-button"
        title={t('editor.italic')}
        onClick={onItalic}
      >
        <MaterialIcon type="format_italic" style={{ fontSize: '16px' }} />
      </button>
      <button
        type="button"
        className="editor-floating-menu-button"
        title={t('editor.inlineMath')}
        onClick={onInlineMath}
      >
        <span style={{ fontFamily: '"Noto Serif", serif', fontWeight: 700, fontSize: '13px' }}>
          $
        </span>
      </button>
    </div>
  );
};
