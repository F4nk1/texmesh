import React, { useState } from 'react';
import * as Y from 'yjs';
import type { CommentThread } from '@texmesh/protocol';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';

export interface CommentsPanelProps {
  threads: CommentThread[];
  activeDocId: string | null;
  activeYText: Y.Text | null;
  currentUser: { id: string; alias: string };
  canEdit: boolean;
  getSelection: () => { from: number; to: number; text: string };
  onAddThread: (thread: CommentThread) => void;
  onReplyThread: (threadId: string, body: string) => void;
  onToggleResolve: (threadId: string) => void;
  onJumpToOffset: (docId: string, offset: number) => void;
}

function encodeRelPos(ytext: Y.Text, index: number): string {
  const rel = Y.createRelativePositionFromTypeIndex(ytext, index);
  const bytes = Y.encodeRelativePosition(rel);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function decodeRelPosOffset(ytext: Y.Text, encoded: string): number | null {
  try {
    const bin = atob(encoded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const rel = Y.decodeRelativePosition(bytes);
    const abs = Y.createAbsolutePositionFromRelativePosition(rel, ytext.doc!);
    return abs ? abs.index : null;
  } catch {
    return null;
  }
}

export const CommentsPanel: React.FC<CommentsPanelProps> = ({
  threads,
  activeDocId,
  activeYText,
  currentUser,
  canEdit,
  getSelection,
  onAddThread,
  onReplyThread,
  onToggleResolve,
  onJumpToOffset,
}) => {
  const [draft, setDraft] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [showResolved, setShowResolved] = useState(false);

  const visibleThreads = threads.filter((t) => (showResolved ? true : !t.resolved));

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || !activeDocId || !activeYText) return;
    const sel = getSelection();
    const thread: CommentThread = {
      id: `cmt_${crypto.randomUUID().slice(0, 10)}`,
      docId: activeDocId,
      anchorFromB64: encodeRelPos(activeYText, sel.from),
      anchorToB64: encodeRelPos(activeYText, sel.to),
      quotedText: sel.text.slice(0, 100),
      resolved: false,
      createdAt: Date.now(),
      messages: [
        {
          id: `msg_${crypto.randomUUID().slice(0, 8)}`,
          authorId: currentUser.id,
          authorAlias: currentUser.alias,
          body: draft.trim(),
          createdAt: Date.now(),
        },
      ],
    };
    onAddThread(thread);
    setDraft('');
  };

  return (
    <div className="ide-rail-panel-shell">
      <div className="rail-panel-header border-bottom" style={{ borderColor: 'var(--border-divider-themed)' }}>
        <h2 className="rail-panel-title">Review</h2>
        <div className="rail-panel-header-actions">
          <button
            type="button"
            className="btn btn-sm rail-panel-header-button-subdued"
            style={{ fontSize: '12px' }}
            onClick={() => setShowResolved((v) => !v)}
          >
            {showResolved ? 'Hide resolved' : 'Resolved'}
          </button>
        </div>
      </div>

      {canEdit && activeDocId && (
        <form
          onSubmit={handleCreate}
          className="p-2 border-bottom"
          style={{ borderColor: 'var(--border-divider-themed)' }}
        >
          <textarea
            rows={2}
            className="form-control form-control-sm mb-2"
            placeholder="Add a comment on the current selection..."
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-sm w-100">
            Add comment
          </button>
        </form>
      )}

      <div className="flex-grow-1 overflow-auto p-2 d-flex flex-column gap-2">
        {visibleThreads.length === 0 ? (
          <div className="text-center py-4 px-3 small text-muted">
            <MaterialIcon type="rate_review" style={{ fontSize: '28px', marginBottom: '6px' }} />
            <p className="mb-0">No comments yet. Select text in the editor to start a review thread.</p>
          </div>
        ) : (
          visibleThreads.map((thread) => (
            <div
              key={thread.id}
              className="card"
              style={{
                backgroundColor: 'var(--bg-secondary-themed)',
                borderColor: 'var(--border-primary-themed)',
                opacity: thread.resolved ? 0.65 : 1,
              }}
            >
              <div className="card-body p-2">
                <div className="d-flex justify-content-between align-items-center mb-1">
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-decoration-none text-truncate"
                    style={{ maxWidth: '170px', fontSize: '12px' }}
                    onClick={() => {
                      if (activeYText && thread.docId === activeDocId) {
                        const off = decodeRelPosOffset(activeYText, thread.anchorFromB64);
                        if (off !== null) onJumpToOffset(thread.docId, off);
                      }
                    }}
                  >
                    {thread.quotedText ? `“${thread.quotedText}”` : 'Jump to anchor'}
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      className="btn btn-sm p-0 border-0 bg-transparent"
                      style={{ color: 'var(--content-positive-themed)' }}
                      title={thread.resolved ? 'Reopen' : 'Resolve'}
                      onClick={() => onToggleResolve(thread.id)}
                    >
                      <MaterialIcon
                        type={thread.resolved ? 'undo' : 'check_circle'}
                        style={{ fontSize: '18px' }}
                      />
                    </button>
                  )}
                </div>

                <div className="d-flex flex-column gap-2 mb-2">
                  {thread.messages.map((m) => (
                    <div key={m.id} className="small">
                      <div className="d-flex justify-content-between text-muted" style={{ fontSize: '11px' }}>
                        <strong style={{ color: 'var(--content-primary-themed)' }}>{m.authorAlias}</strong>
                        <span>{new Date(m.createdAt).toLocaleTimeString()}</span>
                      </div>
                      <div style={{ color: 'var(--content-primary-themed)', whiteSpace: 'pre-wrap' }}>
                        {m.body}
                      </div>
                    </div>
                  ))}
                </div>

                {canEdit && !thread.resolved && (
                  <form
                    className="input-group input-group-sm"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const text = (replyDrafts[thread.id] ?? '').trim();
                      if (!text) return;
                      onReplyThread(thread.id, text);
                      setReplyDrafts((prev) => ({ ...prev, [thread.id]: '' }));
                    }}
                  >
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="Reply..."
                      value={replyDrafts[thread.id] ?? ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [thread.id]: e.target.value }))
                      }
                    />
                    <button type="submit" className="btn btn-outline-secondary btn-sm">
                      <MaterialIcon type="send" style={{ fontSize: '14px' }} />
                    </button>
                  </form>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
