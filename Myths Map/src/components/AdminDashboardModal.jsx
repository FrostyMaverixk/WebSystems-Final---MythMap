import { useCallback, useEffect, useMemo, useState } from 'react';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js';
import { useConfirm } from './ConfirmModal.jsx';
import { DateRangeCalendar } from './DateRangeCalendar.jsx';
import {
  deleteAccountProfile,
  deleteMyth,
  filterAccountsByRole,
  listAccountsForAdmin,
  listAllMythsForAdmin,
  reviewMyth,
} from '../services/api.js';
import {
  dateLabel,
  dateTimeLabel,
  filterSubmissionsByDate,
  kindLabel,
  locationLabel,
  paginateItems,
  statusLabel,
} from '../utils/format.js';

const PAGE_SIZE = 10;

function formatCompactRange({ startDate, endDate }) {
  if (!startDate && !endDate) return '';
  if (startDate && endDate) return `${dateLabel(startDate)} – ${dateLabel(endDate)}`;
  return `From ${dateLabel(startDate || endDate)}`;
}

export function AdminDashboardModal({ isOpen, user, onDataChanged, onToast, onClose }) {
  const [section, setSection] = useState('stories'); // 'stories' | 'accounts'
  const [myths, setMyths] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [dateRange, setDateRange] = useState({ startDate: '', endDate: '' });
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const [submissionsPage, setSubmissionsPage] = useState(1);

  const [accountRoleFilter, setAccountRoleFilter] = useState('all');
  const [accountsPage, setAccountsPage] = useState(1);

  const [notes, setNotes] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const containerRef = useModalFocusTrap(isOpen, onClose);
  const confirm = useConfirm();

  const loadAll = useCallback(async () => {
    if (!isOpen || user?.role !== 'admin') return;
    setLoading(true);
    setError('');
    try {
      const allMyths = await listAllMythsForAdmin();
      const allAccounts = await listAccountsForAdmin(allMyths);
      setMyths(allMyths);
      setAccounts(allAccounts);
      setNotes((prev) => {
        const next = { ...prev };
        for (const myth of allMyths) {
          if (next[myth.id] === undefined) next[myth.id] = myth.reviewNote || '';
        }
        return next;
      });
    } catch (err) {
      setError(err?.message || 'Could not load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, [isOpen, user?.role]);

  useEffect(() => {
    if (isOpen) {
      setSection('stories');
      setAccountRoleFilter('all');
      setDateRange({ startDate: '', endDate: '' });
      setCalendarOpen(false);
      setExpandedIds(new Set());
      setSubmissionsPage(1);
      setAccountsPage(1);
      loadAll();
    }
  }, [isOpen, loadAll]);

  const dateFilteredMyths = useMemo(
    () => filterSubmissionsByDate(myths, dateRange),
    [myths, dateRange]
  );

  const counts = useMemo(() => {
    const c = { pending: 0, needs_revision: 0, approved: 0, rejected: 0 };
    for (const item of dateFilteredMyths) {
      if (Object.hasOwn(c, item.status)) c[item.status]++;
    }
    return c;
  }, [dateFilteredMyths]);

  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.uid, a])),
    [accounts]
  );

  const filteredMyths = useMemo(() => {
    return dateFilteredMyths.filter((myth) => {
      if (statusFilter !== 'all' && myth.status !== statusFilter) return false;
      return true;
    });
  }, [dateFilteredMyths, statusFilter]);

  const paginatedMyths = useMemo(
    () => paginateItems(filteredMyths, submissionsPage, PAGE_SIZE),
    [filteredMyths, submissionsPage]
  );

  const accountCounts = useMemo(() => {
    let admin = 0;
    let explorer = 0;
    for (const account of accounts) {
      if (account.role === 'admin') admin++;
      else explorer++;
    }
    return { total: accounts.length, explorer, admin };
  }, [accounts]);

  const filteredAccounts = useMemo(
    () => filterAccountsByRole(accounts, accountRoleFilter),
    [accounts, accountRoleFilter]
  );

  const paginatedAccounts = useMemo(
    () => paginateItems(filteredAccounts, accountsPage, PAGE_SIZE),
    [filteredAccounts, accountsPage]
  );

  if (!isOpen) return null;

  const hasDateFilter = Boolean(dateRange.startDate || dateRange.endDate);

  const toggleExpandCard = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDecision = async (myth, nextStatus) => {
    const note = (notes[myth.id] ?? myth.reviewNote ?? '').trim();
    if (nextStatus === 'needs_revision' && !note) {
      onToast?.('Add a review note explaining what the contributor should revise.');
      return;
    }

    const promptConfig =
      nextStatus === 'approved'
        ? {
            title: 'Approve & publish story',
            message: `Publish “${myth.title}” on the live atlas so all visitors can read it?`,
            confirmLabel: 'Approve & publish',
            danger: false,
          }
        : nextStatus === 'needs_revision'
        ? {
            title: 'Request revision',
            message: `Send “${myth.title}” back to the contributor with your revision note?`,
            confirmLabel: 'Send revision request',
            danger: false,
          }
        : {
            title: 'Decline submission',
            message: `Mark “${myth.title}” as declined? The contributor will still see any note you attached.`,
            confirmLabel: 'Decline submission',
            danger: true,
          };

    const accepted = await confirm(promptConfig);
    if (!accepted) return;

    setBusyId(myth.id);
    try {
      await reviewMyth({
        mythId: myth.id,
        status: nextStatus,
        reviewNote: note,
        adminUser: user,
      });
      const feedbackMsg =
        nextStatus === 'approved'
          ? 'Story approved and added to the map.'
          : nextStatus === 'needs_revision'
          ? 'Marked as needs revision. The contributor can edit and resubmit.'
          : 'Story declined. The contributor can see your review note.';
      onToast?.(feedbackMsg);
      await Promise.all([loadAll(), onDataChanged?.()]);
    } catch (err) {
      onToast?.(err?.message || 'Could not update submission.');
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteMyth = async (myth) => {
    const accepted = await confirm({
      title: 'Remove submission',
      message: `Permanently remove “${myth.title}” from the atlas and submission history?`,
      confirmLabel: 'Remove submission',
      danger: true,
    });
    if (!accepted) return;
    setBusyId(myth.id);
    try {
      await deleteMyth(myth.id);
      onToast?.('Submission removed.');
      await Promise.all([loadAll(), onDataChanged?.()]);
    } catch (err) {
      onToast?.(err?.message || 'Could not remove submission.');
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteAccount = async (account) => {
    const accepted = await confirm({
      title: 'Remove account profile',
      message: `Remove profile record for ${account.name} (${account.email || account.uid})? Their submitted myths will remain preserved for moderation.`,
      confirmLabel: 'Remove account',
      danger: true,
    });
    if (!accepted) return;
    setBusyId(account.uid);
    try {
      await deleteAccountProfile(account.uid, user.uid);
      onToast?.('Account profile removed. Submitted myths preserved.');
      await loadAll();
    } catch (err) {
      onToast?.(err?.message || 'Could not remove account.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div
      id="admin-panel"
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-heading"
      ref={containerRef}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <section className="panel admin-panel-content">
        <button
          id="close-admin"
          className="close-button"
          type="button"
          aria-label="Close dashboard"
          onClick={onClose}
        >
          ×
        </button>
        <p className="eyebrow">THE KEEPER’S DESK</p>
        <h2 id="admin-heading">Dashboard</h2>

        <div className="dashboard-nav" aria-label="Dashboard sections">
          <button
            type="button"
            id="dashboard-stories"
            aria-controls="dashboard-review"
            aria-pressed={String(section === 'stories')}
            onClick={() => setSection('stories')}
          >
            Submissions
          </button>
          <button
            type="button"
            id="dashboard-users"
            aria-controls="dashboard-accounts"
            aria-pressed={String(section === 'accounts')}
            onClick={() => setSection('accounts')}
          >
            Accounts ({accounts.length})
          </button>
        </div>

        {section === 'stories' ? (
          <section id="dashboard-review" aria-label="Submission review">
            <div id="admin-stats" className="admin-stats">
              <div>
                <strong>{counts.pending}</strong>
                <span>Pending</span>
              </div>
              <div>
                <strong>{counts.needs_revision}</strong>
                <span>Needs revision</span>
              </div>
              <div>
                <strong>{counts.approved}</strong>
                <span>Published</span>
              </div>
              <div>
                <strong>{counts.rejected}</strong>
                <span>Declined</span>
              </div>
            </div>

            <div className="dashboard-filter-row">
              <label className="dashboard-status-field">
                Show submissions
                <select
                  id="admin-filter"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setSubmissionsPage(1);
                  }}
                >
                  <option value="pending">Awaiting review</option>
                  <option value="needs_revision">Needs revision</option>
                  <option value="approved">Published</option>
                  <option value="rejected">Declined</option>
                  <option value="all">All statuses</option>
                </select>
              </label>

              <div className="dashboard-date-trigger-wrap">
                <button
                  type="button"
                  id="admin-date-filter-btn"
                  className={`funnel-filter-btn${hasDateFilter || calendarOpen ? ' is-active' : ''}`}
                  aria-expanded={String(calendarOpen)}
                  aria-label="Filter submissions by submitted date range"
                  title="Filter by submitted date range"
                  onClick={() => setCalendarOpen((open) => !open)}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                  </svg>
                  <span>Date filter</span>
                </button>
                {hasDateFilter && (
                  <button
                    type="button"
                    className="filter-active-chip"
                    title="Clear date filter"
                    onClick={() => {
                      setDateRange({ startDate: '', endDate: '' });
                      setSubmissionsPage(1);
                    }}
                  >
                    <span>{formatCompactRange(dateRange)}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                )}
              </div>
            </div>

            {calendarOpen && (
              <DateRangeCalendar
                startDate={dateRange.startDate}
                endDate={dateRange.endDate}
                onChange={(nextRange) => {
                  setDateRange(nextRange);
                  setSubmissionsPage(1);
                }}
                onClear={() => {
                  setDateRange({ startDate: '', endDate: '' });
                  setSubmissionsPage(1);
                }}
                onClose={() => setCalendarOpen(false)}
              />
            )}

            <div id="pending-list" className="review-list">
              {loading ? (
                <p className="empty-state">Loading submissions…</p>
              ) : error ? (
                <div className="empty-state">
                  <p>{error}</p>
                  <button type="button" onClick={loadAll}>
                    Try again
                  </button>
                </div>
              ) : paginatedMyths.totalItems === 0 ? (
                <p className="empty-state">
                  {hasDateFilter
                    ? 'No submissions match this date range and status.'
                    : statusFilter === 'pending'
                    ? 'All caught up. New stories will appear here for review.'
                    : 'No submissions in this category yet.'}
                </p>
              ) : (
                paginatedMyths.items.map((myth) => {
                  const owner = accountById.get(myth.ownerId);
                  const isBusy = busyId === myth.id;
                  const noteValue = notes[myth.id] ?? myth.reviewNote ?? '';
                  const isExpanded = expandedIds.has(myth.id);

                  return (
                    <article
                      key={myth.id}
                      className={`review-card review-card-expandable${isExpanded ? ' is-expanded' : ''}`}
                    >
                      <button
                        type="button"
                        className="review-card-toggle"
                        aria-expanded={String(isExpanded)}
                        onClick={() => toggleExpandCard(myth.id)}
                      >
                        <div className="story-card-heading">
                          <h3>{myth.title}</h3>
                          <div className="review-card-badges">
                            <span className={`badge ${myth.status}`}>{statusLabel(myth.status)}</span>
                            <span className="review-card-chevron" aria-hidden="true">
                              {isExpanded ? '▾' : '▸'}
                            </span>
                          </div>
                        </div>

                        <div className="review-card-summary-grid">
                          <span>
                            <strong>Account:</strong> {owner ? owner.name : 'Removed account'}
                          </span>
                          <span>
                            <strong>Place:</strong> {locationLabel(myth)}
                          </span>
                          <span>
                            <strong>Submitted:</strong>{' '}
                            {myth.createdAt ? dateLabel(myth.createdAt) : 'Unknown date'}
                          </span>
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="review-card-body">
                          <p className="story-meta">
                            {kindLabel(myth)} · Credited to {myth.author || 'Explorer'}
                            {owner?.email ? ` · ${owner.email}` : ''}
                            {myth.createdAt ? ` · ${dateTimeLabel(myth.createdAt)}` : ''}
                          </p>

                          {myth.imageUrl && (
                            <a
                              className="submission-thumb-link"
                              href={myth.imageUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Inspect full uploaded image"
                            >
                              <img
                                className="submission-thumb"
                                src={myth.imageUrl}
                                alt={`Uploaded preview for ${myth.title}`}
                              />
                            </a>
                          )}

                          <p className="review-story">{myth.story}</p>
                          {myth.source && <p className="story-meta">Source: {myth.source}</p>}

                          {myth.feedbackHistory?.length > 0 && (
                            <div className="feedback-history">
                              <p className="feedback-history-title">Moderation history</p>
                              <ol className="feedback-timeline">
                                {myth.feedbackHistory.map((entry, idx) => (
                                  <li key={`${myth.id}-adm-hist-${idx}`}>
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

                          <label className="review-label">
                            Review note (max 500 chars)
                            <textarea
                              rows={2}
                              maxLength={500}
                              value={noteValue}
                              placeholder="Context, requested edits, or reason for the contributor"
                              onChange={(e) =>
                                setNotes((prev) => ({ ...prev, [myth.id]: e.target.value }))
                              }
                            />
                          </label>

                          <div className="record-actions">
                            {myth.status !== 'approved' && (
                              <button
                                type="button"
                                className="accent-button"
                                disabled={isBusy}
                                onClick={() => handleDecision(myth, 'approved')}
                              >
                                Approve
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDecision(myth, 'needs_revision')}
                            >
                              Request revision
                            </button>
                            {myth.status !== 'rejected' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDecision(myth, 'rejected')}
                              >
                                Reject
                              </button>
                            )}
                            <button
                              type="button"
                              className="remove-record"
                              disabled={isBusy}
                              onClick={() => handleDeleteMyth(myth)}
                            >
                              Remove submission
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>

            {paginatedMyths.totalItems > 0 && (
              <nav className="pagination-bar" aria-label="Submissions pagination">
                <span className="pagination-info">
                  Showing {paginatedMyths.startIndex + 1}–{paginatedMyths.endIndex} of{' '}
                  {paginatedMyths.totalItems}
                </span>
                <div className="pagination-controls">
                  <button
                    type="button"
                    aria-label="Previous submissions page"
                    disabled={paginatedMyths.page <= 1}
                    onClick={() => setSubmissionsPage(Math.max(1, paginatedMyths.page - 1))}
                  >
                    ←
                  </button>
                  <span className="pagination-page">
                    Page {paginatedMyths.page} of {paginatedMyths.totalPages}
                  </span>
                  <button
                    type="button"
                    aria-label="Next submissions page"
                    disabled={paginatedMyths.page >= paginatedMyths.totalPages}
                    onClick={() =>
                      setSubmissionsPage(Math.min(paginatedMyths.totalPages, paginatedMyths.page + 1))
                    }
                  >
                    →
                  </button>
                </div>
              </nav>
            )}
          </section>
        ) : (
          <section id="dashboard-accounts" aria-label="Account directory">
            <div className="admin-stats">
              <div>
                <strong>{accountCounts.total}</strong>
                <span>Total</span>
              </div>
              <div>
                <strong>{accountCounts.explorer}</strong>
                <span>Explorers / Guests</span>
              </div>
              <div>
                <strong>{accountCounts.admin}</strong>
                <span>Administrators</span>
              </div>
            </div>

            <div className="dashboard-filters">
              <label>
                Show accounts
                <select
                  id="admin-account-role"
                  value={accountRoleFilter}
                  onChange={(e) => {
                    setAccountRoleFilter(e.target.value);
                    setAccountsPage(1);
                  }}
                >
                  <option value="all">All accounts ({accountCounts.total})</option>
                  <option value="explorer">Explorers / Guests ({accountCounts.explorer})</option>
                  <option value="admin">Administrators ({accountCounts.admin})</option>
                </select>
              </label>
            </div>

            <div id="admin-accounts" className="review-list">
              {loading ? (
                <p className="empty-state">Loading accounts…</p>
              ) : error ? (
                <div className="empty-state">
                  <p>{error}</p>
                  <button type="button" onClick={loadAll}>
                    Try again
                  </button>
                </div>
              ) : paginatedAccounts.totalItems === 0 ? (
                <p className="empty-state">
                  {accounts.length === 0
                    ? 'No registered accounts found yet.'
                    : 'No accounts in this role category yet.'}
                </p>
              ) : (
                paginatedAccounts.items.map((account) => (
                  <article key={account.uid} className="review-card">
                    <div className="story-card-heading">
                      <h3>{account.name}</h3>
                      <span className={`badge ${account.role === 'admin' ? 'approved' : ''}`}>
                        {account.role === 'admin'
                          ? 'Administrator'
                          : account.role === 'guest'
                          ? 'Guest'
                          : 'Explorer'}
                      </span>
                    </div>
                    <p className="story-meta">
                      {account.email || account.uid}
                      {account.lastActiveAt ? ` · Active ${dateLabel(account.lastActiveAt)}` : ''}
                    </p>
                    <p>
                      {account.submissions}{' '}
                      {account.submissions === 1 ? 'submission' : 'submissions'}
                    </p>
                    {account.uid === user?.uid ? (
                      <p className="story-meta">Your account</p>
                    ) : (
                      <div className="record-actions">
                        <button
                          type="button"
                          className="remove-record"
                          disabled={busyId === account.uid}
                          onClick={() => handleDeleteAccount(account)}
                        >
                          Remove account
                        </button>
                      </div>
                    )}
                  </article>
                ))
              )}
            </div>

            {paginatedAccounts.totalItems > 0 && (
              <nav className="pagination-bar" aria-label="Accounts pagination">
                <span className="pagination-info">
                  Showing {paginatedAccounts.startIndex + 1}–{paginatedAccounts.endIndex} of{' '}
                  {paginatedAccounts.totalItems}
                </span>
                <div className="pagination-controls">
                  <button
                    type="button"
                    aria-label="Previous accounts page"
                    disabled={paginatedAccounts.page <= 1}
                    onClick={() => setAccountsPage(Math.max(1, paginatedAccounts.page - 1))}
                  >
                    ←
                  </button>
                  <span className="pagination-page">
                    Page {paginatedAccounts.page} of {paginatedAccounts.totalPages}
                  </span>
                  <button
                    type="button"
                    aria-label="Next accounts page"
                    disabled={paginatedAccounts.page >= paginatedAccounts.totalPages}
                    onClick={() =>
                      setAccountsPage(Math.min(paginatedAccounts.totalPages, paginatedAccounts.page + 1))
                    }
                  >
                    →
                  </button>
                </div>
              </nav>
            )}
          </section>
        )}
      </section>
    </div>
  );
}
