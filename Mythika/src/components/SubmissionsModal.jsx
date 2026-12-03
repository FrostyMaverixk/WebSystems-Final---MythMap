import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js';
import { useConfirm } from './ConfirmModal.jsx';
import {
  canEditSubmission,
  canOwnerDeleteSubmission,
  deleteOwnRejectedSubmission,
  listMySubmissions,
  markSubmissionReasonsSeen,
} from '../services/api.js';
import {
  dateLabel,
  dateTimeLabel,
  filterSubmissionsByStatus,
  kindLabel,
  locationLabel,
  paginateItems,
  statusLabel,
} from '../utils/format.js';

const PAGE_SIZE = 5;

export function SubmissionsModal({
  isOpen,
  user,
  liveSubmissions,
  onEditResubmit,
  onToast,
  onClose,
}) {
  const [items, setItems] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const panelRef = useRef(null);
  const containerRef = useModalFocusTrap(isOpen, onClose);
  const confirm = useConfirm();

  const load = useCallback(async () => {
    if (!isOpen || !user?.uid) return;
    setLoading(true);
    setError('');
    try {
      const myths = await listMySubmissions(user.uid);
      setItems(myths);
    } catch (err) {
      setError(err?.message || 'Could not load your submissions.');
    } finally {
      setLoading(false);
    }
  }, [isOpen, user?.uid]);

  useEffect(() => {
    if (isOpen) {
      setStatusFilter('all');
      setPage(1);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (Array.isArray(liveSubmissions)) {
      setItems(liveSubmissions);
      setLoading(false);
      setError('');
    }
  }, [isOpen, liveSubmissions]);

  useEffect(() => {
    if (isOpen && !Array.isArray(liveSubmissions)) {
      load();
    }
  }, [isOpen, liveSubmissions, load]);

  const statusCounts = useMemo(() => {
    let approved = 0;
    let rejected = 0;
    for (const item of items) {
      if (item.status === 'approved') approved++;
      else if (item.status === 'rejected') rejected++;
    }
    return { all: items.length, approved, rejected };
  }, [items]);

  const filteredItems = useMemo(
    () => filterSubmissionsByStatus(items, statusFilter),
    [items, statusFilter]
  );

  const paginated = useMemo(
    () => paginateItems(filteredItems, page, PAGE_SIZE),
    [filteredItems, page]
  );

  useEffect(() => {
    if (page > paginated.totalPages) {
      setPage(paginated.totalPages);
    }
  }, [page, paginated.totalPages]);

  useEffect(() => {
    if (isOpen && user?.uid && paginated.items.length > 0) {
      markSubmissionReasonsSeen(paginated.items, user).catch(() => {});
    }
  }, [isOpen, user, paginated.items]);

  if (!isOpen) return null;

  const goToPage = (nextPage) => {
    const clamped = Math.min(paginated.totalPages, Math.max(1, nextPage));
    setPage(clamped);
    panelRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFilterChange = (nextFilter) => {
    setStatusFilter(nextFilter);
    setPage(1);
    panelRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteSubmission = async (myth) => {
    const accepted = await confirm({
      eyebrow: 'DELETE SUBMISSION',
      title: 'Delete submission permanently?',
      message: `Permanently delete “${myth.title}”? This action cannot be undone and you will no longer be able to resend it.`,
      confirmLabel: 'Delete permanently',
      cancelLabel: 'Keep submission',
      danger: true,
    });
    if (!accepted) return;

    setBusyId(myth.id);
    try {
      await deleteOwnRejectedSubmission(myth.id, myth, user);
      setItems((prev) => prev.filter((item) => item.id !== myth.id));
      onToast?.('Your rejected submission was permanently deleted.');
    } catch (err) {
      onToast?.(err?.message || 'Could not delete your submission.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div
      id="submissions-panel"
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="submissions-heading"
      ref={containerRef}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <section className="panel" ref={panelRef}>
        <button
          id="close-submissions"
          type="button"
          className="close-button"
          aria-label="Close submissions"
          onClick={onClose}
        >
          ×
        </button>
        <p className="eyebrow">YOUR CONTRIBUTIONS</p>
        <h2 id="submissions-heading">Stories you’ve shared</h2>
        <p className="panel-intro">
          Follow your tales from submission to approval, edit pending stories before review,
          rectify and resend rejected stories, or permanently delete rejected submissions.
        </p>

        {!loading && !error && items.length > 0 && (
          <div
            className="dashboard-nav submissions-filter-nav"
            role="group"
            aria-label="Filter your submissions"
          >
            <button
              type="button"
              id="submissions-filter-all"
              aria-pressed={String(statusFilter === 'all')}
              onClick={() => handleFilterChange('all')}
            >
              All submissions ({statusCounts.all})
            </button>
            <button
              type="button"
              id="submissions-filter-approved"
              aria-pressed={String(statusFilter === 'approved')}
              onClick={() => handleFilterChange('approved')}
            >
              Approved ({statusCounts.approved})
            </button>
            <button
              type="button"
              id="submissions-filter-rejected"
              aria-pressed={String(statusFilter === 'rejected')}
              onClick={() => handleFilterChange('rejected')}
            >
              Rejected ({statusCounts.rejected})
            </button>
          </div>
        )}

        <div id="submissions-list" className="review-list">
          {loading ? (
            <p className="empty-state">Loading your stories…</p>
          ) : error ? (
            <div className="empty-state">
              <p>{error}</p>
              <button type="button" onClick={load}>
                Try again
              </button>
            </div>
          ) : items.length === 0 ? (
            <p className="empty-state">
              Your story starts here. Choose “Share a myth” and pin a location on the map.
            </p>
          ) : paginated.totalItems === 0 ? (
            <p className="empty-state">
              {statusFilter === 'approved'
                ? 'You don’t have any approved submissions yet.'
                : 'You don’t have any rejected submissions.'}
            </p>
          ) : (
            paginated.items.map((myth) => {
              const canEdit = canEditSubmission(myth);
              const canDelete = canOwnerDeleteSubmission(myth, user);
              const isPending = myth.status === 'pending';
              const isRejected = myth.status === 'rejected' || myth.status === 'needs_revision';
              const isBusy = busyId === myth.id;

              return (
                <article key={myth.id} className="review-card">
                  <div className="story-card-heading">
                    <h3>{myth.title}</h3>
                    <span className={`badge ${myth.status}`}>{statusLabel(myth.status)}</span>
                  </div>
                  <p className="story-meta">
                    {myth.author} · {kindLabel(myth)}
                    {myth.createdAt ? ` · ${dateLabel(myth.createdAt)}` : ''}
                  </p>
                  {myth.imageUrl && (
                    <a
                      className="submission-thumb-link"
                      href={myth.imageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <img
                        className="submission-thumb"
                        src={myth.imageUrl}
                        alt={`${myth.title} attached illustration`}
                      />
                    </a>
                  )}
                  <p className="review-story">{myth.story}</p>
                  <p className="story-meta">{locationLabel(myth)}</p>
                  {myth.source && <p className="story-meta">Source: {myth.source}</p>}

                  {isRejected && (
                    <div className="rejection-callout" role="status">
                      <p className="rejection-callout-title">Submission rejected</p>
                      {myth.reviewNote && (
                        <p className="rejection-callout-reason">
                          <strong>Reason:</strong> {myth.reviewNote}
                        </p>
                      )}
                      <p className="rejection-callout-help">
                        You can rectify your story and resend it for review, or delete this
                        submission permanently.
                      </p>
                    </div>
                  )}

                  {!isRejected && myth.reviewNote && (
                    <p className="review-note">
                      <strong>Latest note:</strong> {myth.reviewNote}
                    </p>
                  )}

                  {myth.feedbackHistory?.length > 0 && (
                    <div className="feedback-history">
                      <p className="feedback-history-title">Feedback timeline</p>
                      <ol className="feedback-timeline">
                        {myth.feedbackHistory.map((entry, idx) => (
                          <li key={`${myth.id}-hist-${idx}`}>
                            <div className="timeline-head">
                              <span className={`badge ${entry.status}`}>
                                {statusLabel(entry.status)}
                              </span>
                              <span>{entry.reviewerName || 'Administrator'}</span>
                              {entry.createdAt && <time>{dateTimeLabel(entry.createdAt)}</time>}
                            </div>
                            {entry.note && <p className="timeline-note">{entry.note}</p>}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {(canEdit || canDelete) && (
                    <div className="record-actions">
                      {canEdit && (
                        <button
                          type="button"
                          className="accent-button"
                          disabled={isBusy}
                          onClick={() => onEditResubmit?.(myth)}
                        >
                          {isPending ? 'Edit submission' : 'Edit & resend'}
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          className="remove-record"
                          disabled={isBusy}
                          onClick={() => handleDeleteSubmission(myth)}
                        >
                          Delete permanently
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>

        {!loading && !error && paginated.totalItems > 0 && (
          <nav className="pagination-bar" aria-label="My submissions pagination">
            <span className="pagination-info">
              Showing {paginated.startIndex + 1}–{paginated.endIndex} of {paginated.totalItems}
            </span>
            <div className="pagination-controls">
              <button
                type="button"
                aria-label="Previous submissions page"
                disabled={paginated.page <= 1}
                onClick={() => goToPage(paginated.page - 1)}
              >
                ←
              </button>
              <span className="pagination-page">
                Page {paginated.page} of {paginated.totalPages}
              </span>
              <button
                type="button"
                aria-label="Next submissions page"
                disabled={paginated.page >= paginated.totalPages}
                onClick={() => goToPage(paginated.page + 1)}
              >
                →
              </button>
            </div>
          </nav>
        )}
      </section>
    </div>
  );
}
