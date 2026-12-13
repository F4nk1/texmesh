import React, { useEffect, useRef, useState } from 'react';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';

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
  const [draft, setDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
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
        <h2 className="rail-panel-title">Chat</h2>
      </div>

      <div className="flex-grow-1 overflow-auto p-2 d-flex flex-column gap-2">
        {messages.length === 0 ? (
          <div className="text-center py-4 px-3 small text-muted">
            <MaterialIcon type="forum" style={{ fontSize: '28px', marginBottom: '6px' }} />
            <p className="mb-0">
              No messages yet. Start a real-time discussion with collaborators in this project.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const mine = msg.authorId === currentUserId;
            return (
              <div
                key={msg.id}
                className="p-2 rounded border small"
                style={{
                  backgroundColor: mine ? 'var(--bg-accent-03)' : 'var(--bg-secondary-themed)',
                  borderColor: 'var(--border-primary-themed)',
                  color: 'var(--content-primary-themed)',
                }}
              >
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
                <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{msg.body}</div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-2 border-top"
        style={{ borderColor: 'var(--border-divider-themed)' }}
      >
        <div className="input-group input-group-sm">
          <input
            type="text"
            className="form-control form-control-sm"
            placeholder="Send a message…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            className="btn btn-primary btn-sm d-inline-flex align-items-center"
            aria-label="Send message"
          >
            <MaterialIcon type="send" style={{ fontSize: '15px' }} />
          </button>
        </div>
      </form>
    </div>
  );
};
