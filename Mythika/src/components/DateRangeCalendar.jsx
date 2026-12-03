import { useEffect, useState } from 'react';
import { toLocalDateKey } from '../utils/format.js';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function parseDateKey(key) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function formatShortDate(key) {
  const date = parseDateKey(key);
  if (!date) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function DateRangeCalendar({ startDate = '', endDate = '', onChange, onClear, onClose }) {
  const initialRef = parseDateKey(startDate) || new Date();
  const [viewYear, setViewYear] = useState(initialRef.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialRef.getMonth());

  useEffect(() => {
    const parsed = parseDateKey(startDate);
    if (parsed) {
      setViewYear(parsed.getFullYear());
      setViewMonth(parsed.getMonth());
    }
  }, [startDate]);

  const todayKey = toLocalDateKey(new Date());
  const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const cells = [];
  for (let i = 0; i < firstDayOfMonth; i++) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const key = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    cells.push({ day, key });
  }

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleDayClick = (key) => {
    if (!startDate || (startDate && endDate)) {
      onChange?.({ startDate: key, endDate: '' });
      return;
    }
    if (key < startDate) {
      onChange?.({ startDate: key, endDate: startDate });
    } else {
      onChange?.({ startDate, endDate: key });
    }
  };

  const rangeSummary =
    startDate && endDate
      ? `${formatShortDate(startDate)} – ${formatShortDate(endDate)}`
      : startDate
      ? `From ${formatShortDate(startDate)} · Pick end date`
      : 'Pick a start and end date';

  return (
    <div className="date-calendar-popover" role="region" aria-label="Filter submissions by date range">
      <div className="calendar-head">
        <button
          type="button"
          className="calendar-nav-btn"
          aria-label="Previous month"
          onClick={handlePrevMonth}
        >
          ←
        </button>
        <strong>
          {MONTHS[viewMonth]} {viewYear}
        </strong>
        <button
          type="button"
          className="calendar-nav-btn"
          aria-label="Next month"
          onClick={handleNextMonth}
        >
          →
        </button>
      </div>

      <div className="calendar-grid" role="grid" aria-label={`${MONTHS[viewMonth]} ${viewYear}`}>
        {WEEKDAYS.map((wd) => (
          <span key={wd} className="calendar-weekday" aria-hidden="true">
            {wd}
          </span>
        ))}
        {cells.map((cell, idx) => {
          if (!cell) {
            return <span key={`empty-${idx}`} className="calendar-spacer" aria-hidden="true" />;
          }
          const isStart = cell.key === startDate;
          const isEnd = cell.key === endDate;
          const isInRange = Boolean(startDate && endDate && cell.key > startDate && cell.key < endDate);
          const isToday = cell.key === todayKey;

          const classes = ['calendar-day'];
          if (isStart) classes.push('is-range-start');
          if (isEnd) classes.push('is-range-end');
          if (isInRange) classes.push('is-in-range');
          if (isToday) classes.push('is-today');

          return (
            <button
              key={cell.key}
              type="button"
              className={classes.join(' ')}
              aria-pressed={String(isStart || isEnd || isInRange)}
              aria-label={formatShortDate(cell.key)}
              onClick={() => handleDayClick(cell.key)}
            >
              {cell.day}
            </button>
          );
        })}
      </div>

      <div className="calendar-footer">
        <span className="calendar-range-summary">{rangeSummary}</span>
        <div className="calendar-footer-actions">
          {(startDate || endDate) && (
            <button type="button" onClick={onClear}>
              Clear
            </button>
          )}
          <button type="button" className="accent-button" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
