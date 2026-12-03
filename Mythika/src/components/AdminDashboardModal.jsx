import { useCallback, useEffect, useMemo, useState } from 'react';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js';
import { useConfirm, useConfirmReason } from './ConfirmModal.jsx';
import { DateRangeCalendar } from './DateRangeCalendar.jsx';
import {
  canRemoveSubmission,
  deleteAccountProfile,
  deleteMyth,
  filterAccountsByRole,
  formatRemainingReasonTime,
  getModerationEntryExpiryMs,
  listAccountsForAdmin,
  listAllMythsForAdmin,
  pruneExpiredModerationReasons,
  purgeExpiredModerationReasonsForAdmin,
  requiresModerationReason,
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

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const containerRef = useModalFocusTrap(isOpen, onClose);
  const confirm = useConfirm();
  const confirmWithReason = useConfirmReason();

  const loadAll = useCallback(async () => {
    if (!isOpen || user?.role !== 'admin') return;
    setLoading(true);
    setError('');
    try {
      const allMyths = await listAllMythsForAdmin();
      const allAccounts = await listAccountsForAdmin(allMyths);
      setMyths(allMyths);
      setAccounts(allAccounts);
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

  useEffect(() => {
    if (!isOpen) return undefined;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || myths.length === 0) return undefined;
    const hasExpired = myths.some((myth) => pruneExpiredModerationReasons(myth, nowMs).changed);
    if (!hasExpired) return undefined;
    let active = true;
    purgeExpiredModerationReasonsForAdmin(myths, nowMs)
      .then((cleaned) => {
        if (active) setMyths(cleaned);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, myths, nowMs]);

  const dateFilteredMyths = useMemo(
    () => filterSubmissionsByDate(myths, dateRange),
    [myths, dateRange]
  );

  const counts = useMemo(() => {
    const c = { pending: 0, approved: 0, rejected: 0, removed: 0 };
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
    let finalNote = '';

    if (requiresModerationReason(nextStatus)) {
      const reasonPrompts = {
        rejected: {
          eyebrow: 'REJECT SUBMISSION',
          title: 'Reject submission',
          message: `Reject “${myth.title}” and explain what needs to be fixed so the contributor can revise and resend it or delete it.`,
          inputLabel: 'Reason for rejection / required changes (required)',
          inputPlaceholder: 'Explain why this submission was rejected or what needs to be fixed…',
          requiredMessage: 'Please provide a reason explaining why this submission was rejected.',
          confirmLabel: 'Reject submission',
          danger: true,
        },
        removed: {
          eyebrow: 'REMOVE FROM ATLAS',
          title: 'Remove published submission',
          message: `Remove “${myth.title}” from the live atlas? The contributor will see your reason.`,
          inputLabel: 'Reason for removal (required)',
          inputPlaceholder: 'Explain why this accepted story is being removed from the live atlas…',
          requiredMessage: 'Please provide a reason explaining why this published submission is being removed.',
          confirmLabel: 'Remove from atlas',
          danger: true,
        },
      };
      const result = await confirmWithReason({
        ...reasonPrompts[nextStatus],
        initialValue: '',
        required: true,
      });
      if (!result.confirmed) return;
      finalNote = result.reason;
    } else {
      const isRestore = myth.status === 'removed';
      const accepted = await confirm({
        eyebrow: isRestore ? 'RESTORE STORY' : 'APPROVE STORY',
        title: isRestore ? 'Restore & publish story' : 'Approve & publish story',
        message: `Publish “${myth.title}” on the live atlas so all visitors can read it?`,
        confirmLabel: isRestore ? 'Restore & publish' : 'Approve & publish',
        danger: false,
      });
      if (!accepted) return;
    }

    setBusyId(myth.id);
    try {
      await reviewMyth({
        mythId: myth.id,
        status: nextStatus,
        reviewNote: finalNote,
        adminUser: user,
      });
      const feedbackMsg =
        nextStatus === 'approved'
          ? myth.status === 'removed'
            ? 'Story restored and published on the map.'
            : 'Story approved and added to the map.'
          : nextStatus === 'removed'
          ? 'Published submission removed from the map with your reason recorded.'
          : 'Submission rejected. The contributor has been notified with your reason.';
      onToast?.(feedbackMsg);
      await Promise.all([loadAll(), onDataChanged?.()]);
    } catch (err) {
      onToast?.(err?.message || 'Could not update submission.');
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteMyth = async (myth) => {
    if (!['rejected', 'removed'].includes(myth.status)) {
      onToast?.('Approve or reject the submission before deleting it.');
      return;
    }
    const accepted = await confirm({
      title: 'Permanently delete submission',
      message: `Permanently delete “${myth.title}” from the atlas and submission history?`,
      confirmLabel: 'Delete submission',
      danger: true,
    });
    if (!accepted) return;
    setBusyId(myth.id);
    try {
      await deleteMyth(myth.id, myth);
      onToast?.('Submission permanently deleted.');
      await Promise.all([loadAll(), onDataChanged?.()]);
    } catch (err) {
      onToast?.(err?.message || 'Could not delete submission.');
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
                <strong>{counts.approved}</strong>
                <span>Approved</span>
              </div>
              <div>
                <strong>{counts.rejected}</strong>
                <span>Rejected</span>
              </div>
              <div>
                <strong>{counts.removed}</strong>
                <span>Removed</span>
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
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                  <option value="removed">Removed</option>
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
                  const isExpanded = expandedIds.has(myth.id);
                  const pruned = pruneExpiredModerationReasons(myth, nowMs);
                  const historyEntries = pruned.feedbackHistory;
                  const hasStandaloneReviewNote = Boolean(
                    pruned.reviewNote &&
                      !historyEntries.some(
                        (entry) =>
                          String(entry?.note || '').trim() === String(pruned.reviewNote || '').trim()
                      )
                  );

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

                          {historyEntries.length > 0 && (
                            <div className="feedback-history">
                              <p className="feedback-history-title">Moderation history</p>
                              <ol className="feedback-timeline">
                                {historyEntries.map((entry, idx) => {
                                  const isTimedStatus =
                                    entry.status === 'rejected' || entry.status === 'removed';
                                  const expiresAtMs = isTimedStatus
                                    ? getModerationEntryExpiryMs(entry, myth.status)
                                    : null;
                                  return (
                                    <li key={`${myth.id}-adm-hist-${idx}`}>
                                      <div className="timeline-head">
                                        <span className={`badge ${entry.status}`}>
                                          {statusLabel(entry.status)}
                                        </span>
                                        <span>{entry.reviewerName || 'Administrator'}</span>
                                        {entry.createdAt && <time>{dateTimeLabel(entry.createdAt)}</time>}
                                        {isTimedStatus && (
                                          <span className="reason-timer-badge">
                                            {expiresAtMs !== null
                                              ? `Auto-removes in ${formatRemainingReasonTime(
                                                  expiresAtMs,
                                                  nowMs
                                                )}`
                                              : '24h timer starts once explorer views'}
                                          </span>
                                        )}
                                      </div>
                                      {entry.note && <p className="timeline-note">{entry.note}</p>}
                                    </li>
                                  );
                                })}
                              </ol>
                            </div>
                          )}

                          {hasStandaloneReviewNote && (
                            <div className="review-note">
                              <p style={{ margin: 0 }}>
                                <strong>Latest reason:</strong> {pruned.reviewNote}
                              </p>
                              {['rejected', 'removed'].includes(myth.status) && (
                                <p style={{ margin: '6px 0 0' }}>
                                  <span className="reason-timer-badge">
                                    {myth.reasonSeenAt && Number.isFinite(Date.parse(myth.reasonSeenAt))
                                      ? `Auto-removes in ${formatRemainingReasonTime(
                                          Date.parse(myth.reasonSeenAt) + 24 * 60 * 60 * 1000,
                                          nowMs
                                        )}`
                                      : '24h timer starts once explorer views'}
                                  </span>
                                </p>
                              )}
                            </div>
                          )}

                          <div className="record-actions">
                            {myth.status === 'removed' ? (
                              <>
                                <button
                                  type="button"
                                  className="accent-button"
                                  disabled={isBusy}
                                  onClick={() => handleDecision(myth, 'approved')}
                                >
                                  Restore & publish
                                </button>
                                <button
                                  type="button"
                                  className="remove-record"
                                  disabled={isBusy}
                                  onClick={() => handleDeleteMyth(myth)}
                                >
                                  Delete permanently
                                </button>
                              </>
                            ) : (
                              <>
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
                                {myth.status !== 'rejected' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleDecision(myth, 'rejected')}
                                  >
                                    Reject
                                  </button>
                                )}
                                {canRemoveSubmission(myth) &&
                                  (myth.status === 'approved' ? (
                                    <button
                                      type="button"
                                      className="remove-record"
                                      disabled={isBusy}
                                      onClick={() => handleDecision(myth, 'removed')}
                                    >
                                      Remove submission
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      className="remove-record"
                                      disabled={isBusy}
                                      onClick={() => handleDeleteMyth(myth)}
                                    >
                                      Remove submission
                                    </button>
                                  ))}
                              </>
                            )}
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
