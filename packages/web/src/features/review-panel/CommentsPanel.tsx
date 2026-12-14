import React, { useMemo, useState } from 'react';
import * as Y from 'yjs';
import type { CommentThread } from '@texmesh/protocol';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';

export interface CommentsPanelProps {
  threads: CommentThread[];
  activeDocId: string | null;
  activeFilePath: string | null;
  activeYText: Y.Text | null;
  activeThreadId?: string | null;
  currentUser: { id: string; alias: string };
  canEdit: boolean;
  getSelection: () => { from: number; to: number; text: string };
  onSelectThread?: (threadId: string | null) => void;
  onAddThread: (thread: CommentThread) => void;
  onReplyThread: (threadId: string, body: string) => void;
  onEditMessage?: (threadId: string, messageId: string, newBody: string) => void;
  onDeleteThread?: (threadId: string) => void;
  onToggleResolve: (threadId: string) => void;
  onJumpToThread: (thread: CommentThread) => void;
}

export function encodeRelPos(ytext: Y.Text, index: number): string {
  const clamped = Math.max(0, Math.min(ytext.length, index));
  const rel = Y.createRelativePositionFromTypeIndex(ytext, clamped);
  const bytes = Y.encodeRelativePosition(rel);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function decodeRelPosOffset(ytext: Y.Text, encoded: string): number | null {
  if (!ytext.doc) return null;
  try {
    const bin = atob(encoded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const rel = Y.decodeRelativePosition(bytes);
    const abs = Y.createAbsolutePositionFromRelativePosition(rel, ytext.doc);
    return abs ? abs.index : null;
  } catch {
    return null;
  }
}

export const CommentsPanel: React.FC<CommentsPanelProps> = ({
  threads,
  activeDocId,
  activeFilePath,
  activeYText,
  activeThreadId = null,
  currentUser,
  canEdit,
  getSelection,
  onSelectThread,
  onAddThread,
  onReplyThread,
  onEditMessage,
  onDeleteThread,
  onToggleResolve,
  onJumpToThread,
}) => {
  const { t } = useI18n();
  const [scope, setScope] = useState<'current' | 'overview'>('current');
  const [draft, setDraft] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [editingMsg, setEditingMsg] = useState<{ threadId: string; msgId: string; body: string } | null>(null);
  const [showResolved, setShowResolved] = useState(false);

  const visibleThreads = useMemo(() => {
    return threads.filter((th) => {
      if (!showResolved && th.resolved) return false;
      if (scope === 'current' && activeDocId) {
        return th.docId === activeDocId || (activeFilePath && th.filePath === activeFilePath);
      }
      return true;
    });
  }, [threads, showResolved, scope, activeDocId, activeFilePath]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || !activeDocId || !activeYText) return;
    const sel = getSelection();
    const thread: CommentThread = {
      id: `cmt_${crypto.randomUUID().slice(0, 10)}`,
      docId: activeDocId,
      filePath: activeFilePath ?? undefined,
      anchorFromB64: encodeRelPos(activeYText, sel.from),
      anchorToB64: encodeRelPos(activeYText, sel.to),
      quotedText: sel.text.slice(0, 120),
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
    onSelectThread?.(thread.id);
    setDraft('');
  };

  return (
    <div className="ide-rail-panel-shell review-panel">
      <div
        className="rail-panel-header border-bottom"
        style={{ borderColor: 'var(--border-divider-themed)' }}
      >
        <h2 className="rail-panel-title">{t('ide.review')}</h2>
        <div className="rail-panel-header-actions">
          <button
            type="button"
            className="btn btn-sm rail-panel-header-button-subdued"
            style={{ fontSize: '11px' }}
            onClick={() => setShowResolved((v) => !v)}
          >
            {t('review.showResolved')} {showResolved ? '✓' : ''}
          </button>
        </div>
      </div>

      {/* Overleaf Current file | Overview Tabs */}
      <div
        className="d-flex border-bottom px-2 pt-2 gap-1"
        style={{ borderColor: 'var(--border-divider-themed)', backgroundColor: 'var(--bg-secondary-themed)' }}
      >
        <button
          type="button"
          className={`btn btn-sm flex-grow-1 rounded-top border-0 ${
            scope === 'current' ? 'fw-semibold' : 'text-muted'
          }`}
          style={{
            fontSize: '12px',
            borderBottom: scope === 'current' ? '2px solid var(--green-60)' : '2px solid transparent',
            backgroundColor: scope === 'current' ? 'var(--bg-primary-themed)' : 'transparent',
            color: scope === 'current' ? 'var(--content-primary-themed)' : undefined,
          }}
          onClick={() => setScope('current')}
        >
          {t('review.currentFile')}
        </button>
        <button
          type="button"
          className={`btn btn-sm flex-grow-1 rounded-top border-0 ${
            scope === 'overview' ? 'fw-semibold' : 'text-muted'
          }`}
          style={{
            fontSize: '12px',
            borderBottom: scope === 'overview' ? '2px solid var(--green-60)' : '2px solid transparent',
            backgroundColor: scope === 'overview' ? 'var(--bg-primary-themed)' : 'transparent',
            color: scope === 'overview' ? 'var(--content-primary-themed)' : undefined,
          }}
          onClick={() => setScope('overview')}
        >
          {t('review.overview')} ({threads.filter((th) => !th.resolved).length})
        </button>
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
            placeholder={t('review.noComments')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" disabled={!draft.trim()} className="btn btn-primary btn-sm w-100">
            {t('editor.addComment')}
          </button>
        </form>
      )}

      <div className="flex-grow-1 overflow-auto p-2 d-flex flex-column gap-2">
        {visibleThreads.length === 0 ? (
          <div className="text-center py-4 px-3 small text-muted">
            <MaterialIcon type="rate_review" style={{ fontSize: '28px', marginBottom: '6px' }} />
            <p className="mb-0">{t('review.noComments')}</p>
          </div>
        ) : (
          visibleThreads.map((thread) => {
            const isSelected = thread.id === activeThreadId;
            return (
              <div
                key={thread.id}
                className="card"
                onClick={() => onSelectThread?.(thread.id)}
                style={{
                  backgroundColor: 'var(--bg-secondary-themed)',
                  borderColor: isSelected
                    ? 'var(--yellow-40, #eab308)'
                    : 'var(--border-primary-themed)',
                  borderLeftWidth: isSelected ? '3px' : '1px',
                  opacity: thread.resolved ? 0.65 : 1,
                }}
              >
                <div className="card-body p-2">
                  <div className="d-flex justify-content-between align-items-start gap-1 mb-1">
                    <button
                      type="button"
                      className="btn btn-link btn-sm p-0 text-decoration-none text-start text-truncate"
                      style={{ maxWidth: '185px', fontSize: '12px' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectThread?.(thread.id);
                        onJumpToThread(thread);
                      }}
                    >
                      {scope === 'overview' && thread.filePath && (
                        <span className="badge text-bg-secondary me-1" style={{ fontSize: '9px' }}>
                          {thread.filePath}
                        </span>
                      )}
                      <span>
                        {thread.quotedText ? `“${thread.quotedText}”` : 'Jump to anchor'}
                      </span>
                    </button>

                    {canEdit && (
                      <div className="d-inline-flex align-items-center gap-1 flex-shrink-0">
                        <button
                          type="button"
                          className="btn btn-sm p-0 border-0 bg-transparent"
                          style={{ color: 'var(--content-positive-themed)' }}
                          title={thread.resolved ? t('review.reopen') : t('review.resolve')}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleResolve(thread.id);
                          }}
                        >
                          <MaterialIcon
                            type={thread.resolved ? 'undo' : 'check_circle'}
                            style={{ fontSize: '17px' }}
                          />
                        </button>
                        {onDeleteThread && (
                          <button
                            type="button"
                            className="btn btn-sm p-0 border-0 bg-transparent text-danger"
                            title={t('common.delete')}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteThread(thread.id);
                            }}
                          >
                            <MaterialIcon type="delete_outline" style={{ fontSize: '16px' }} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="d-flex flex-column gap-2 mb-2">
                    {thread.messages.map((m) => {
                      const isEditingThis =
                        editingMsg?.threadId === thread.id && editingMsg.msgId === m.id;
                      const isMine = m.authorId === currentUser.id;

                      return (
                        <div key={m.id} className="small">
                          <div
                            className="d-flex justify-content-between align-items-center text-muted"
                            style={{ fontSize: '11px' }}
                          >
                            <strong style={{ color: 'var(--content-primary-themed)' }}>
                              {m.authorAlias}
                            </strong>
                            <span className="d-inline-flex align-items-center gap-1">
                              <span>
                                {new Date(m.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                              {isMine && canEdit && onEditMessage && !isEditingThis && (
                                <button
                                  type="button"
                                  className="btn btn-sm p-0 border-0 bg-transparent text-muted"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingMsg({
                                      threadId: thread.id,
                                      msgId: m.id,
                                      body: m.body,
                                    });
                                  }}
                                >
                                  <MaterialIcon type="edit" style={{ fontSize: '13px' }} />
                                </button>
                              )}
                            </span>
                          </div>

                          {isEditingThis ? (
                            <form
                              className="mt-1 d-flex gap-1"
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (editingMsg.body.trim()) {
                                  onEditMessage?.(thread.id, m.id, editingMsg.body.trim());
                                }
                                setEditingMsg(null);
                              }}
                            >
                              <input
                                autoFocus
                                type="text"
                                className="form-control form-control-sm"
                                value={editingMsg.body}
                                onChange={(e) =>
                                  setEditingMsg({ ...editingMsg, body: e.target.value })
                                }
                              />
                              <button type="submit" className="btn btn-primary btn-sm px-2 py-0">
                                OK
                              </button>
                            </form>
                          ) : (
                            <div
                              style={{
                                color: 'var(--content-primary-themed)',
                                whiteSpace: 'pre-wrap',
                              }}
                            >
                              {m.body}
                            </div>
                          )}
                        </div>
                      );
                    })}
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
                        placeholder={t('review.replyPlaceholder')}
                        value={replyDrafts[thread.id] ?? ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [thread.id]: e.target.value }))
                        }
                      />
                      <button
                        type="submit"
                        className="btn btn-outline-secondary btn-sm"
                        title={t('review.replyBtn')}
                      >
                        <MaterialIcon type="send" style={{ fontSize: '14px' }} />
                      </button>
                    </form>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
