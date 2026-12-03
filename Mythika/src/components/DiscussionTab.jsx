import { useCallback, useEffect, useState } from 'react';
import { useConfirm } from './ConfirmModal.jsx';
import {
  buildReplyTree,
  canParticipateInDiscussion,
  createComment,
  deleteComment,
  listStoryComments,
  togglePinComment,
  updateComment,
} from '../services/api.js';
import { firebaseReady } from '../services/firebase.js';
import { dateTimeLabel, roleLabel } from '../utils/format.js';

const COOLDOWN_SECONDS = 10;
const MAX_COMMENT_LENGTH = 1000;
const MAX_VISUAL_INDENT_DEPTH = 3;

export function DiscussionTab({
  storyId,
  user,
  onCountChange,
  onRequireAuth,
  onToast,
}) {
  const [comments, setComments] = useState([]);
  const [repliesByRoot, setRepliesByRoot] = useState({});
  const [collapsedThreads, setCollapsedThreads] = useState(() => new Set());
  const [openMenuId, setOpenMenuId] = useState(null);
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  // Top-level composer
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  // Inline reply state: { id, rootId, authorName }
  const [replyTarget, setReplyTarget] = useState(null);
  const [replyBody, setReplyBody] = useState('');
  const [replySubmitting, setReplySubmitting] = useState(false);

  // Inline edit state
  const [editingId, setEditingId] = useState(null);
  const [editBody, setEditBody] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);

  const canWrite = canParticipateInDiscussion(user);
  const isAdmin = Boolean(canWrite && user?.role === 'admin');
  const confirm = useConfirm();

  // Cooldown countdown timer
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const loadInitial = useCallback(async () => {
    if (!storyId || !firebaseReady) {
      setComments([]);
      setRepliesByRoot({});
      setCollapsedThreads(new Set());
      setHasMore(false);
      setNextCursor(null);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const page = await listStoryComments(storyId, { pageSize: 20 });
      setComments(page.comments);
      setRepliesByRoot(page.repliesByRoot || {});
      setCollapsedThreads(new Set());
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      setError(err.message || 'Could not load discussion.');
    } finally {
      setLoading(false);
    }
  }, [storyId]);

  useEffect(() => {
    setReplyTarget(null);
    setEditingId(null);
    setOpenMenuId(null);
    setBody('');
    setReplyBody('');
    loadInitial();
  }, [loadInitial]);

  // Close open comment ellipsis menu on outside pointerdown or Escape.
  useEffect(() => {
    if (!openMenuId) return undefined;
    const onPointerDown = (event) => {
      if (!event.target?.closest?.('.comment-menu-wrap')) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpenMenuId(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openMenuId]);

  const handleLoadMore = async () => {
    if (!hasMore || loadingMore || !nextCursor) return;
    setLoadingMore(true);
    try {
      const page = await listStoryComments(storyId, { pageSize: 20, cursor: nextCursor });
      setComments((prev) => [...prev, ...page.comments]);
      setRepliesByRoot((prev) => {
        const merged = { ...prev };
        for (const [rootId, items] of Object.entries(page.repliesByRoot || {})) {
          const existing = merged[rootId] || [];
          const seen = new Set(existing.map((r) => r.id));
          merged[rootId] = [...existing, ...items.filter((r) => !seen.has(r.id))];
        }
        return merged;
      });
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      onToast?.(err.message || 'Could not load more comments.');
    } finally {
      setLoadingMore(false);
    }
  };

  const handlePostTopLevel = async (event) => {
    event.preventDefault();
    if (!canWrite) {
      onRequireAuth?.(
        'Create a free Explorer account or sign in to post in the discussion.',
        'register'
      );
      return;
    }
    if (cooldown > 0 || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const created = await createComment({
        storyId,
        parentId: null,
        rootId: null,
        user,
        authorName: user.name,
        body,
      });
      setComments((prev) => {
        const pinned = prev.filter((c) => c.pinned);
        const regular = prev.filter((c) => !c.pinned);
        return [...pinned, created, ...regular];
      });
      setBody('');
      setCooldown(COOLDOWN_SECONDS);
      onCountChange?.(1);
      onToast?.('Comment posted to the discussion.');
    } catch (err) {
      setError(err.message || 'Could not post comment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReplyButtonClick = (target) => {
    if (!canWrite) {
      onRequireAuth?.(
        `Create a free Explorer account or sign in to reply to ${target.authorName} and join the discussion.`,
        'register'
      );
      return;
    }
    if (replyTarget?.id === target.id) {
      setReplyTarget(null);
      setReplyBody('');
    } else {
      setReplyTarget(target);
      setReplyBody('');
    }
  };

  const handlePostReply = async (event) => {
    event.preventDefault();
    if (!replyTarget) return;
    if (!canWrite) {
      onRequireAuth?.('Create a free Explorer account or sign in to reply.', 'register');
      return;
    }
    if (cooldown > 0 || replySubmitting) return;
    setReplySubmitting(true);
    setError('');
    const target = replyTarget;
    try {
      const created = await createComment({
        storyId,
        parentId: target.id,
        rootId: target.rootId,
        replyToName: target.authorName,
        user,
        authorName: user.name,
        body: replyBody,
      });
      setRepliesByRoot((prev) => ({
        ...prev,
        [target.rootId]: [...(prev[target.rootId] || []), created],
      }));
      setCollapsedThreads((prev) => {
        if (!prev.has(target.rootId)) return prev;
        const next = new Set(prev);
        next.delete(target.rootId);
        return next;
      });
      setReplyBody('');
      setReplyTarget(null);
      setCooldown(COOLDOWN_SECONDS);
      onCountChange?.(1);
      onToast?.('Reply posted.');
    } catch (err) {
      setError(err.message || 'Could not post reply.');
    } finally {
      setReplySubmitting(false);
    }
  };

  const handleSaveEdit = async (event, comment) => {
    event.preventDefault();
    if (editSubmitting) return;
    setEditSubmitting(true);
    setError('');
    try {
      const trimmed = editBody.trim();
      await updateComment({ storyId, commentId: comment.id, body: trimmed });
      const now = new Date().toISOString();
      if (!comment.parentId) {
        setComments((prev) =>
          prev.map((c) => (c.id === comment.id ? { ...c, body: trimmed, updatedAt: now } : c))
        );
      } else {
        const rootKey = comment.rootId || comment.parentId;
        setRepliesByRoot((prev) => ({
          ...prev,
          [rootKey]: (prev[rootKey] || []).map((r) =>
            r.id === comment.id ? { ...r, body: trimmed, updatedAt: now } : r
          ),
        }));
      }
      setEditingId(null);
      setEditBody('');
      onToast?.('Comment updated.');
    } catch (err) {
      setError(err.message || 'Could not update comment.');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleTogglePin = async (comment) => {
    if (!isAdmin) return;
    const nextPinned = !comment.pinned;
    try {
      await togglePinComment({ storyId, commentId: comment.id, pinned: nextPinned });
      setComments((prev) => {
        const updated = prev.map((c) =>
          c.id === comment.id ? { ...c, pinned: nextPinned } : c
        );
        return updated.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return (b.createdAt || '').localeCompare(a.createdAt || '');
        });
      });
      onToast?.(nextPinned ? 'Comment pinned to top.' : 'Comment unpinned.');
    } catch (err) {
      onToast?.(err.message || 'Could not update pin state.');
    }
  };

  const handleDelete = async (comment, hasChildReplies = false) => {
    const isTopLevel = !comment.parentId;
    const branchReplies = isTopLevel ? (repliesByRoot[comment.id]?.length || 0) : 0;
    const prompt = isTopLevel
      ? branchReplies > 0
        ? `Delete this comment and all ${branchReplies} ${branchReplies === 1 ? 'reply' : 'replies'} in this thread?`
        : 'Delete this comment?'
      : hasChildReplies
      ? 'Delete this reply? Other comments and replies in this thread will remain.'
      : 'Delete this reply?';

    const accepted = await confirm({
      title: isTopLevel ? 'Delete comment' : 'Delete reply',
      message: prompt,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!accepted) return;

    try {
      const res = await deleteComment({
        storyId,
        commentId: comment.id,
        isTopLevel,
      });
      if (isTopLevel) {
        setComments((prev) => prev.filter((c) => c.id !== comment.id));
        setRepliesByRoot((prev) => {
          const next = { ...prev };
          delete next[comment.id];
          return next;
        });
        if (replyTarget?.rootId === comment.id) {
          setReplyTarget(null);
          setReplyBody('');
        }
        onCountChange?.(-(res?.deletedCount || 1 + branchReplies));
      } else {
        const rootKey = comment.rootId || comment.parentId;
        setRepliesByRoot((prev) => ({
          ...prev,
          [rootKey]: (prev[rootKey] || []).filter((r) => r.id !== comment.id),
        }));
        if (replyTarget?.id === comment.id) {
          setReplyTarget(null);
          setReplyBody('');
        }
        onCountChange?.(-1);
      }
      onToast?.(isTopLevel ? 'Comment thread deleted.' : 'Reply deleted.');
    } catch (err) {
      onToast?.(err.message || 'Could not delete comment.');
    }
  };

  const toggleCollapseThread = (rootId) => {
    setCollapsedThreads((prev) => {
      const next = new Set(prev);
      if (next.has(rootId)) next.delete(rootId);
      else next.add(rootId);
      return next;
    });
  };

  const renderReplyComposer = (target) => (
    <form className="reply-composer" onSubmit={handlePostReply}>
      <div className="label-row">
        <label htmlFor={`reply-input-${target.id}`}>
          Reply to {target.authorName}
        </label>
        <span>
          {replyBody.length} / {MAX_COMMENT_LENGTH}
        </span>
      </div>
      <textarea
        id={`reply-input-${target.id}`}
        rows={2}
        maxLength={MAX_COMMENT_LENGTH}
        value={replyBody}
        onChange={(e) => setReplyBody(e.target.value)}
        placeholder="Write a reply…"
        required
      />
      <div className="inline-actions">
        <button
          type="button"
          onClick={() => {
            setReplyTarget(null);
            setReplyBody('');
          }}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="accent-button"
          disabled={replySubmitting || cooldown > 0 || replyBody.trim().length < 1}
        >
          {replySubmitting
            ? 'Replying…'
            : cooldown > 0
            ? `Wait ${cooldown}s`
            : 'Post reply'}
        </button>
      </div>
    </form>
  );

  const renderReplyBranch = (rootComment, parentId, childrenByParent, depth = 1) => {
    const items = childrenByParent[parentId] || [];
    if (items.length === 0) return null;

    const listClass =
      depth <= MAX_VISUAL_INDENT_DEPTH ? 'reply-list' : 'reply-list is-max-indent';

    return (
      <div className={listClass} aria-label={depth === 1 ? 'Replies' : 'Nested replies'}>
        {items.map((reply) => {
          const isReplyAuthor = Boolean(canWrite && reply.authorUid === user.uid);
          const isReplyEditing = editingId === reply.id;
          const childReplies = childrenByParent[reply.id] || [];
          const isReplyingHere = canWrite && replyTarget?.id === reply.id;
          const showContext = depth >= 2 || reply.parentDeleted;

          return (
            <div key={reply.id} className="reply-card">
              <header className="comment-header">
                <div className="comment-author-line">
                  <strong>{reply.authorName}</strong>
                  <span className={`role-pill role-${reply.authorRole}`}>
                    {roleLabel(reply.authorRole)}
                  </span>
                </div>
                <time className="comment-time">{dateTimeLabel(reply.createdAt)}</time>
              </header>

              {showContext && (
                <p className={`reply-context${reply.parentDeleted ? ' is-deleted' : ''}`}>
                  ↳{' '}
                  {reply.parentDeleted
                    ? 'Replying to a deleted comment'
                    : `Replying to ${reply.replyToName || 'comment'}`}
                </p>
              )}

              {isReplyEditing ? (
                <form className="inline-edit-form" onSubmit={(e) => handleSaveEdit(e, reply)}>
                  <textarea
                    rows={2}
                    maxLength={MAX_COMMENT_LENGTH}
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    required
                  />
                  <div className="inline-actions">
                    <span className="char-hint">
                      {editBody.length} / {MAX_COMMENT_LENGTH}
                    </span>
                    <button type="button" onClick={() => setEditingId(null)}>
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="accent-button"
                      disabled={editSubmitting || editBody.trim().length < 1}
                    >
                      Save
                    </button>
                  </div>
                </form>
              ) : (
                <p className="comment-body">{reply.body}</p>
              )}

              <div className="comment-actions">
                <button
                  type="button"
                  className="link-action"
                  onClick={() =>
                    handleReplyButtonClick({
                      id: reply.id,
                      rootId: rootComment.id,
                      authorName: reply.authorName,
                    })
                  }
                >
                  {isReplyingHere ? 'Cancel reply' : 'Reply'}
                </button>
                {isReplyAuthor && !isReplyEditing && (
                  <button
                    type="button"
                    className="link-action"
                    onClick={() => {
                      setEditingId(reply.id);
                      setEditBody(reply.body);
                    }}
                  >
                    Edit
                  </button>
                )}
                {(isReplyAuthor || isAdmin) && (
                  <button
                    type="button"
                    className="link-action remove-record"
                    onClick={() => handleDelete(reply, childReplies.length > 0)}
                  >
                    Delete
                  </button>
                )}
              </div>

              {isReplyingHere && renderReplyComposer({
                id: reply.id,
                rootId: rootComment.id,
                authorName: reply.authorName,
              })}

              {renderReplyBranch(rootComment, reply.id, childrenByParent, depth + 1)}
            </div>
          );
        })}
      </div>
    );
  };

  if (!firebaseReady) {
    return (
      <div className="reader-tab-section">
        <p className="empty-state">
          Community discussions are temporarily unavailable right now. Please check back later.
        </p>
      </div>
    );
  }

  return (
    <div className="reader-tab-section">
      {canWrite ? (
        <form className="thread-composer" onSubmit={handlePostTopLevel}>
          <div className="label-row">
            <label htmlFor="new-comment-body">Add to the discussion</label>
            <span>
              {body.length.toLocaleString()} / {MAX_COMMENT_LENGTH.toLocaleString()}
            </span>
          </div>
          <textarea
            id="new-comment-body"
            rows={3}
            maxLength={MAX_COMMENT_LENGTH}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Share a local memory, sighting, or regional detail about this creature…"
            required
          />
          <div className="composer-actions">
            <span className="composer-role-hint">
              Posting as <strong>{user.name}</strong>{' '}
              <span className={`role-pill role-${user.role}`}>{roleLabel(user.role)}</span>
            </span>
            <button
              type="submit"
              className="accent-button"
              disabled={submitting || cooldown > 0 || body.trim().length < 1}
            >
              {submitting
                ? 'Posting…'
                : cooldown > 0
                ? `Wait ${cooldown}s`
                : 'Post comment'}
            </button>
          </div>
        </form>
      ) : (
        <div className="auth-prompt-card">
          <p className="auth-prompt-title">Want to join the discussion?</p>
          <p>
            Create a free Explorer account to post comments and replies, save your favorite legends,
            rate stories, and share local myths on the map.
          </p>
          <div className="auth-prompt-actions">
            <button
              type="button"
              className="accent-button"
              onClick={() =>
                onRequireAuth?.(
                  'Create a free Explorer account to join creature discussions, save favorites, rate legends, and share local myths.',
                  'register'
                )
              }
            >
              Create Explorer account
            </button>
            <button
              type="button"
              onClick={() =>
                onRequireAuth?.(
                  'Sign in to your Explorer account to post comments and replies.',
                  'signin'
                )
              }
            >
              Sign in
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <p className="empty-state">Loading discussion…</p>
      ) : comments.length === 0 ? (
        <p className="empty-state">
          No comments yet. Start the thread with your thoughts or local folklore variants.
        </p>
      ) : (
        <div className="comment-list">
          {comments.map((comment) => {
            const { childrenByParent, totalReplies } = buildReplyTree(
              comment.id,
              repliesByRoot[comment.id] || []
            );
            const isAuthor = Boolean(canWrite && comment.authorUid === user.uid);
            const isEditing = editingId === comment.id;
            const isReplyingTop = canWrite && replyTarget?.id === comment.id;
            const isCollapsed = collapsedThreads.has(comment.id);
            const isMenuOpen = openMenuId === comment.id;
            const hasMenuActions =
              totalReplies > 0 || (isAuthor && !isEditing) || isAdmin;

            return (
              <article
                key={comment.id}
                className={`comment-card${comment.pinned ? ' is-pinned' : ''}`}
              >
                <header className="comment-header">
                  <div className="comment-author-line">
                    <strong>{comment.authorName}</strong>
                    <span className={`role-pill role-${comment.authorRole}`}>
                      {roleLabel(comment.authorRole)}
                    </span>
                    {comment.pinned && <span className="badge pinned-badge">Pinned</span>}
                  </div>
                  <time className="comment-time">{dateTimeLabel(comment.createdAt)}</time>
                </header>

                {isEditing ? (
                  <form className="inline-edit-form" onSubmit={(e) => handleSaveEdit(e, comment)}>
                    <textarea
                      rows={3}
                      maxLength={MAX_COMMENT_LENGTH}
                      value={editBody}
                      onChange={(e) => setEditBody(e.target.value)}
                      required
                    />
                    <div className="inline-actions">
                      <span className="char-hint">
                        {editBody.length} / {MAX_COMMENT_LENGTH}
                      </span>
                      <button type="button" onClick={() => setEditingId(null)}>
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="accent-button"
                        disabled={editSubmitting || editBody.trim().length < 1}
                      >
                        Save
                      </button>
                    </div>
                  </form>
                ) : (
                  <p className="comment-body">{comment.body}</p>
                )}

                <div className="comment-actions">
                  <button
                    type="button"
                    className="link-action"
                    onClick={() =>
                      handleReplyButtonClick({
                        id: comment.id,
                        rootId: comment.id,
                        authorName: comment.authorName,
                      })
                    }
                  >
                    {isReplyingTop ? 'Cancel reply' : 'Reply'}
                  </button>
                  {totalReplies > 0 && isCollapsed && (
                    <button
                      type="button"
                      className="link-action toggle-replies-btn"
                      aria-expanded="false"
                      onClick={() => toggleCollapseThread(comment.id)}
                    >
                      Show {totalReplies} {totalReplies === 1 ? 'reply' : 'replies'}
                    </button>
                  )}
                  {hasMenuActions && (
                    <div className="comment-menu-wrap">
                      <button
                        type="button"
                        className="link-action comment-menu-trigger"
                        aria-haspopup="menu"
                        aria-expanded={String(isMenuOpen)}
                        aria-label="More comment options"
                        title="More options"
                        onClick={() => setOpenMenuId(isMenuOpen ? null : comment.id)}
                      >
                        ⋯
                      </button>
                      {isMenuOpen && (
                        <div className="comment-menu-dropdown" role="menu">
                          {totalReplies > 0 && (
                            <button
                              type="button"
                              role="menuitem"
                              className="comment-menu-item"
                              onClick={() => {
                                toggleCollapseThread(comment.id);
                                setOpenMenuId(null);
                              }}
                            >
                              {isCollapsed
                                ? `Show ${totalReplies} ${totalReplies === 1 ? 'reply' : 'replies'}`
                                : `Hide ${totalReplies} ${totalReplies === 1 ? 'reply' : 'replies'}`}
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              role="menuitem"
                              className="comment-menu-item"
                              onClick={() => {
                                setOpenMenuId(null);
                                handleTogglePin(comment);
                              }}
                            >
                              {comment.pinned ? 'Unpin comment' : 'Pin comment'}
                            </button>
                          )}
                          {isAuthor && !isEditing && (
                            <button
                              type="button"
                              role="menuitem"
                              className="comment-menu-item"
                              onClick={() => {
                                setOpenMenuId(null);
                                setEditingId(comment.id);
                                setEditBody(comment.body);
                              }}
                            >
                              Edit
                            </button>
                          )}
                          {(isAuthor || isAdmin) && (
                            <button
                              type="button"
                              role="menuitem"
                              className="comment-menu-item is-danger"
                              onClick={() => {
                                setOpenMenuId(null);
                                handleDelete(comment);
                              }}
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {isReplyingTop && renderReplyComposer({
                  id: comment.id,
                  rootId: comment.id,
                  authorName: comment.authorName,
                })}

                {!isCollapsed && renderReplyBranch(comment, comment.id, childrenByParent, 1)}
              </article>
            );
          })}

          {hasMore && (
            <button
              type="button"
              className="full-button load-more-btn"
              disabled={loadingMore}
              onClick={handleLoadMore}
            >
              {loadingMore ? 'Loading more…' : 'Load more comments'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
