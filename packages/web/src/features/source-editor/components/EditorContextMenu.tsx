import React from 'react';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export interface EditorContextMenuProps {
  x: number;
  y: number;
  readOnly: boolean;
  linkedFileAtCursor: string | null;
  onJumpToPdf?: () => void;
  onAddComment?: () => void;
  onOpenProjectFile?: (filePath: string) => void;
  onBold: () => void;
  onItalic: () => void;
  onCopy: () => void;
  onClose: () => void;
}

export const EditorContextMenu: React.FC<EditorContextMenuProps> = ({
  x,
  y,
  readOnly,
  linkedFileAtCursor,
  onJumpToPdf,
  onAddComment,
  onOpenProjectFile,
  onBold,
  onItalic,
  onCopy,
  onClose,
}) => {
  const { t } = useI18n();

  return (
    <ul
      className="dropdown-menu show shadow"
      style={{
        position: 'fixed',
        top: `${Math.min(y, window.innerHeight - 240)}px`,
        left: `${Math.min(x, window.innerWidth - 220)}px`,
        zIndex: 1080,
        minWidth: '215px',
      }}
    >
      {onJumpToPdf && (
        <li>
          <button
            type="button"
            className="dropdown-item d-flex align-items-center gap-2"
            onClick={() => {
              onClose();
              onJumpToPdf();
            }}
          >
            <MaterialIcon type="arrow_forward" style={{ fontSize: '16px' }} />
            <span>{t('editor.ctxJumpToPdf')}</span>
          </button>
        </li>
      )}
      {onAddComment && (
        <li>
          <button
            type="button"
            className="dropdown-item d-flex align-items-center gap-2"
            onClick={() => {
              onClose();
              onAddComment();
            }}
          >
            <MaterialIcon type="add_comment" style={{ fontSize: '16px' }} />
            <span>{t('editor.ctxAddComment')}</span>
          </button>
        </li>
      )}
      {linkedFileAtCursor && onOpenProjectFile && (
        <li>
          <button
            type="button"
            className="dropdown-item d-flex align-items-center gap-2"
            onClick={() => {
              onClose();
              onOpenProjectFile(linkedFileAtCursor);
            }}
          >
            <MaterialIcon type="file_open" style={{ fontSize: '16px' }} />
            <span>{t('editor.ctxOpenLinkedFile', { file: linkedFileAtCursor })}</span>
          </button>
        </li>
      )}
      <li>
        <hr className="dropdown-divider my-1" />
      </li>
      {!readOnly && (
        <>
          <li>
            <button
              type="button"
              className="dropdown-item d-flex align-items-center gap-2"
              onClick={() => {
                onClose();
                onBold();
              }}
            >
              <MaterialIcon type="format_bold" style={{ fontSize: '16px' }} />
              <span>{t('editor.bold')}</span>
            </button>
          </li>
          <li>
            <button
              type="button"
              className="dropdown-item d-flex align-items-center gap-2"
              onClick={() => {
                onClose();
                onItalic();
              }}
            >
              <MaterialIcon type="format_italic" style={{ fontSize: '16px' }} />
              <span>{t('editor.italic')}</span>
            </button>
          </li>
        </>
      )}
      <li>
        <button
          type="button"
          className="dropdown-item d-flex align-items-center gap-2"
          onClick={() => {
            onClose();
            onCopy();
          }}
        >
          <MaterialIcon type="content_copy" style={{ fontSize: '16px' }} />
          <span>{t('common.copy')}</span>
        </button>
      </li>
    </ul>
  );
};
