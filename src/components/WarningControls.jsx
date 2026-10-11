import { useState } from 'react';
import { warningState, localDate } from '../lib/warnings';
import { Notice } from './common';

export default function WarningControls({
  warning,
  resolutions,
  onResolve,
  today = localDate(),
  compact = false,
  disabled = false,
}) {
  const [date, setDate] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  if (!warning) return null;
  const state = warningState(warning, resolutions, today);
  const selectedDate = date ?? (state.status === 'later' ? state.resolution.date : '');
  const earliest = new Date(`${today}T12:00:00`);
  earliest.setDate(earliest.getDate() + 1);
  const apply = async (action) => {
    setBusy(true);
    setError('');
    try {
      await onResolve(action, warning.signature);
      setDate(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const message =
    state.status === 'accepted'
      ? 'Warning accepted'
      : state.status === 'later'
        ? `Expected availability: ${state.resolution.date} · warning paused`
        : '';
  if (compact)
    return (
      <span className={`small ${message ? 'muted' : 'text-danger'}`}>
        {message || warning.messages.join(' ')}
      </span>
    );
  return (
    <section
      className={`warning-controls ${state.status === 'active' ? 'unresolved' : 'resolved'}`}
    >
      {message ? (
        <>
          <p className="warning-resolution">{message}</p>
          <details>
            <summary>View acknowledged warning</summary>
            {warning.messages.map((m, i) => (
              <p key={i} className="small muted">
                {m}
              </p>
            ))}
          </details>
        </>
      ) : (
        <>
          {state.expired && (
            <p className="warning-resolution">
              Expected availability date reached ({state.resolution.date}). Check availability
              again.
            </p>
          )}
          {warning.messages.map((m, i) => (
            <p key={i} className="small text-danger">
              {m}
            </p>
          ))}
        </>
      )}
      {onResolve && (
        <div className="warning-actions">
          {state.status === 'active' && (
            <button
              type="button"
              className="button secondary small-button"
              disabled={busy || disabled}
              onClick={() => apply({ mode: 'accepted' })}
            >
              Accept warning
            </button>
          )}
          <label className="field">
            <span className="field-label">Expected availability date</span>
            <input
              type="date"
              aria-label="Expected availability date"
              min={localDate(earliest)}
              value={selectedDate}
              onChange={(e) => setDate(e.target.value)}
              disabled={busy || disabled}
            />
          </label>
          <button
            type="button"
            className="button secondary small-button"
            disabled={busy || disabled || !selectedDate}
            onClick={() => apply({ mode: 'later', date: selectedDate })}
          >
            Available later
          </button>
          {state.status !== 'active' && (
            <button
              type="button"
              className="text-button"
              disabled={busy || disabled}
              onClick={() => apply({ mode: 'clear' })}
            >
              Show warning again
            </button>
          )}
        </div>
      )}
      <Notice error>{error}</Notice>
    </section>
  );
}
