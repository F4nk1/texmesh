import React, { useState } from 'react';
import * as Y from 'yjs';
import { MessageSquare, Check, Plus, Send } from 'lucide-react';
import { bytesToBase64Url, base64UrlToBytes, type CommentThread } from '@texmesh/protocol';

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
  const [newBody, setNewBody] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [showResolved, setShowResolved] = useState(false);

  const visibleThreads = threads.filter((th) => showResolved || !th.resolved);

  const handleCreate = () => {
    if (!activeDocId || !activeYText || !newBody.trim()) return;
    const sel = getSelection();
    const relFrom = Y.createRelativePositionFromTypeIndex(activeYText, sel.from);
    const relTo = Y.createRelativePositionFromTypeIndex(activeYText, sel.to);

    const thread: CommentThread = {
      id: `cmt_${crypto.randomUUID().slice(0, 10)}`,
      docId: activeDocId,
      anchorFromB64: bytesToBase64Url(Y.encodeRelativePosition(relFrom)),
      anchorToB64: bytesToBase64Url(Y.encodeRelativePosition(relTo)),
      quotedText: sel.text.slice(0, 140),
      resolved: false,
      createdAt: Date.now(),
      messages: [
        {
          id: `msg_${crypto.randomUUID().slice(0, 8)}`,
          authorId: currentUser.id,
          authorAlias: currentUser.alias,
          body: newBody.trim(),
          createdAt: Date.now(),
        },
      ],
    };
    onAddThread(thread);
    setNewBody('');
  };

  const handleJump = (thread: CommentThread) => {
    if (!activeYText || thread.docId !== activeDocId || !activeYText.doc) {
      onJumpToOffset(thread.docId, 0);
      return;
    }
    try {
      const rel = Y.decodeRelativePosition(base64UrlToBytes(thread.anchorFromB64));
      const abs = Y.createAbsolutePositionFromRelativePosition(rel, activeYText.doc);
      onJumpToOffset(thread.docId, abs?.index ?? 0);
    } catch {
      onJumpToOffset(thread.docId, 0);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-900/80 border-l border-slate-800">
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800 text-xs">
        <span className="font-semibold text-slate-200 flex items-center gap-1.5">
          <MessageSquare className="w-3.5 h-3.5 text-sky-400" /> Comentarios ({visibleThreads.length})
        </span>
        <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
          <input
            type="checkbox"
            checked={showResolved}
            onChange={(e) => setShowResolved(e.target.checked)}
            className="rounded border-slate-700"
          />
          Resueltos
        </label>
      </div>

      {canEdit && activeDocId && (
        <div className="p-2.5 border-b border-slate-800 space-y-2 bg-slate-950/50">
          <textarea
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            rows={2}
            placeholder="Comentar sobre la selección actual..."
            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500 resize-none"
          />
          <button
            type="button"
            disabled={!newBody.trim()}
            onClick={handleCreate}
            className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Anclar comentario
          </button>
        </div>
      )}

      <div className="flex-1 overflow-auto p-2.5 space-y-3">
        {visibleThreads.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-6">
            Sin comentarios activos. Selecciona texto en el editor para anclar un hilo.
          </p>
        ) : (
          visibleThreads.map((th) => (
            <div
              key={th.id}
              className={`rounded-xl border p-2.5 space-y-2 text-xs ${
                th.resolved
                  ? 'bg-slate-950/40 border-slate-800/70 opacity-70'
                  : 'bg-slate-950/80 border-slate-800'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleJump(th)}
                  className="text-left text-[11px] font-mono text-sky-400 hover:underline truncate cursor-pointer"
                  title="Ir a la posición anclada"
                >
                  {th.quotedText ? `"${th.quotedText}"` : 'Ir al ancla'}
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => onToggleResolve(th.id)}
                    className={`p-1 rounded cursor-pointer shrink-0 ${
                      th.resolved
                        ? 'bg-emerald-900/60 text-emerald-300'
                        : 'hover:bg-slate-800 text-slate-400 hover:text-emerald-300'
                    }`}
                    title={th.resolved ? 'Reabrir hilo' : 'Marcar resuelto'}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                {th.messages.map((m) => (
                  <div key={m.id} className="bg-slate-900/80 rounded-lg px-2 py-1.5">
                    <div className="flex items-center justify-between text-[10px] text-slate-400 mb-0.5">
                      <span className="font-semibold text-slate-300">{m.authorAlias}</span>
                      <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    <p className="text-slate-200 whitespace-pre-wrap">{m.body}</p>
                  </div>
                ))}
              </div>

              {canEdit && !th.resolved && (
                <div className="flex gap-1.5 pt-1">
                  <input
                    type="text"
                    value={replyDrafts[th.id] ?? ''}
                    onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [th.id]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && replyDrafts[th.id]?.trim()) {
                        onReplyThread(th.id, replyDrafts[th.id]!.trim());
                        setReplyDrafts((prev) => ({ ...prev, [th.id]: '' }));
                      }
                    }}
                    placeholder="Responder..."
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                  <button
                    type="button"
                    disabled={!replyDrafts[th.id]?.trim()}
                    onClick={() => {
                      const txt = replyDrafts[th.id]?.trim();
                      if (!txt) return;
                      onReplyThread(th.id, txt);
                      setReplyDrafts((prev) => ({ ...prev, [th.id]: '' }));
                    }}
                    className="p-1.5 rounded-md bg-slate-800 hover:bg-sky-600 text-slate-200 disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
