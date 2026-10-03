import { useState } from 'react';
import { Modal, Field, Notice } from './common';
import { LEVELS } from '../lib/model';
import { countStatus } from '../lib/counting';

function CountRow({ component, today, onCheck }) {
  const [stock, setStock] = useState(component.stock),
    [estimated, setEstimated] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const status = countStatus(component, today);
  return (
    <article className="count-row" aria-label={`Count ${component.name}`}>
      <div>
        <strong>{component.name}</strong>
        <p className="small muted">
          {component.mpn} · {component.location || 'No location'}
        </p>
        <p className="small">
          {status.label}
          {status.date && ` · ${status.date}`}
        </p>
      </div>
      <Field label={`Count mode for ${component.name}`}>
        <select value={stock.mode} onChange={(e) => setStock({ ...stock, mode: e.target.value })}>
          <option value="exact">Exact quantity</option>
          <option value="level">Approximate level</option>
        </select>
      </Field>
      {stock.mode === 'exact' ? (
        <Field label={`Counted quantity for ${component.name}`}>
          <input
            type="number"
            min="0"
            step="1"
            value={stock.count}
            onChange={(e) =>
              setStock({ ...stock, count: e.target.value === '' ? '' : Number(e.target.value) })
            }
          />
        </Field>
      ) : (
        <Field label={`Observed level for ${component.name}`}>
          <select
            value={stock.level}
            onChange={(e) => setStock({ ...stock, level: e.target.value })}
          >
            {LEVELS.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </Field>
      )}
      {stock.mode === 'exact' && (
        <label className="check-label">
          <input
            type="checkbox"
            checked={estimated}
            onChange={(e) => setEstimated(e.target.checked)}
          />
          Estimate
        </label>
      )}
      <button
        className="button secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError('');
          try {
            await onCheck(component, stock, estimated);
          } catch (e) {
            setError(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Save check for {component.name}
      </button>
      <Notice error>{error}</Notice>
    </article>
  );
}
export default function CountDialog({ components, today, onCheck, onClose }) {
  const [location, setLocation] = useState('*'),
    [dueOnly, setDueOnly] = useState(true),
    [limit, setLimit] = useState(100);
  const locations = [...new Set(components.map((c) => c.location))].sort();
  const list = components
    .filter(
      (c) =>
        (location === '*' || c.location === location) &&
        (!dueOnly || countStatus(c, today).needsCheck),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Modal
      title="Check physical stock"
      subtitle="Work through one drawer at a time. Each saved check stays in your encrypted inventory."
      wide
      onClose={onClose}
    >
      <div className="modal-body">
        <div className="form-grid">
          <Field label="Storage location to check">
            <select
              value={location}
              onChange={(e) => {
                setLocation(e.target.value);
                setLimit(100);
              }}
            >
              <option value="*">All locations</option>
              {locations.map((l) => (
                <option key={l} value={l}>
                  {l || 'No location'}
                </option>
              ))}
            </select>
          </Field>
          <label className="check-label">
            <input
              type="checkbox"
              checked={dueOnly}
              onChange={(e) => setDueOnly(e.target.checked)}
            />
            Only unchecked, changed, or overdue
          </label>
        </div>
        <Notice>
          {list.length} components to check. Save records today’s physical check. Quantities stay
          unchanged until you save a row; no supplier fetching is involved.
        </Notice>
        <div className="count-list">
          {list.slice(0, limit).map((c) => (
            <CountRow key={`${c.id}:${c.revision}`} component={c} today={today} onCheck={onCheck} />
          ))}
        </div>
        {!list.length && <p>No components need checking in this view.</p>}
        {list.length > limit && (
          <button className="button secondary top-space" onClick={() => setLimit((n) => n + 100)}>
            Show 100 more
          </button>
        )}
      </div>
      <footer className="modal-footer">
        <button className="button secondary" onClick={onClose}>
          Done
        </button>
      </footer>
    </Modal>
  );
}
