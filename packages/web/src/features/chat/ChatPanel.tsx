import React, { useEffect, useRef, useState } from 'react';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';

export interface ProjectChatMessage {
  id: string;
  authorId: string;
  authorAlias: string;
  body: string;
  createdAt: number;
}

export interface ChatPanelProps {
  messages: ProjectChatMessage[];
  currentUserId: string;
  onSendMessage: (body: string) => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  currentUserId,
  onSendMessage,
}) => {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const submitMessage = () => {
    const cleaned = draft.trim();
    if (!cleaned) return;
    onSendMessage(cleaned);
    setDraft('');
  };

  return (
    <div className="ide-rail-panel-shell">
      <div
        className="rail-panel-header border-bottom"
        style={{ borderColor: 'var(--border-divider-themed)' }}
      >
        <h2 className="rail-panel-title">{t('ide.chat')}</h2>
      </div>

      <div className="flex-grow-1 overflow-auto p-2 d-flex flex-column gap-2">
        {messages.length === 0 ? (
          <div className="text-center py-4 px-3 small text-muted">
            <MaterialIcon type="forum" style={{ fontSize: '28px', marginBottom: '6px' }} />
            <p className="mb-0">{t('chat.empty')}</p>
          </div>
        ) : (
          messages.map((msg, idx) => {
            const mine = msg.authorId === currentUserId;
            const prev = idx > 0 ? messages[idx - 1] : null;
            const grouped =
              prev && prev.authorId === msg.authorId && msg.createdAt - prev.createdAt < 180_000;

            return (
              <div
                key={msg.id}
                className="p-2 rounded border small"
                style={{
                  marginTop: grouped ? '-4px' : undefined,
                  backgroundColor: mine ? 'var(--bg-accent-03)' : 'var(--bg-secondary-themed)',
                  borderColor: 'var(--border-primary-themed)',
                  color: 'var(--content-primary-themed)',
                }}
              >
                {!grouped && (
                  <div
                    className="d-flex justify-content-between align-items-center mb-1"
                    style={{ fontSize: '11px' }}
                  >
                    <strong style={{ color: mine ? 'var(--green-70)' : 'var(--content-primary-themed)' }}>
                      {msg.authorAlias}
                    </strong>
                    <span className="text-muted">
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                )}
                <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{msg.body}</div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitMessage();
        }}
        className="p-2 border-top"
        style={{ borderColor: 'var(--border-divider-themed)' }}
      >
        <div className="d-flex gap-1 align-items-end">
          <textarea
            rows={2}
            className="form-control form-control-sm"
            style={{ resize: 'none' }}
            placeholder={t('chat.placeholder')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submitMessage();
              }
            }}
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            className="btn btn-primary btn-sm d-inline-flex align-items-center"
            style={{ height: '32px' }}
            aria-label={t('chat.send')}
          >
            <MaterialIcon type="send" style={{ fontSize: '15px' }} />
          </button>
        </div>
      </form>
    </div>
  );
};
