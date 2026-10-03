import { useState } from 'react';
import { Field, Notice } from './common';
import { checkCount, countStatus } from '../lib/counting';

export default function CountControls({ component, onChange, today }) {
  const [date, setDate] = useState(today),
    [estimated, setEstimated] = useState(false),
    [error, setError] = useState('');
  const status = countStatus(component, today);
  return (
    <section className="count-controls">
      <h3>Count confidence</h3>
      <p>
        <strong>{status.label}</strong>
        {status.date && ` · Last physically checked: ${status.date}`}
      </p>
      {component.countCheck?.stock && (
        <p className="small muted">
          At that check:{' '}
          {component.countCheck.stock.mode === 'exact'
            ? `${component.countCheck.stock.count} pcs`
            : component.countCheck.stock.level}
          . Later stock edits require another check.
        </p>
      )}
      <div className="form-grid">
        <Field label="Physical check date">
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Recheck after days">
          <input
            type="number"
            min="1"
            max="3650"
            value={component.countCheck?.intervalDays ?? 90}
            onChange={(e) =>
              onChange({
                countCheck: {
                  confidence: 'unverified',
                  ...component.countCheck,
                  intervalDays: Number(e.target.value),
                },
              })
            }
          />
        </Field>
      </div>
      {component.stock.mode === 'exact' && (
        <label className="check-label">
          <input
            type="checkbox"
            checked={estimated}
            onChange={(e) => setEstimated(e.target.checked)}
          />
          This numeric quantity is an estimate
        </label>
      )}
      <div className="button-row">
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            try {
              onChange({ countCheck: checkCount(component, date, today, estimated).countCheck });
              setError('');
            } catch (e) {
              setError(e.message);
            }
          }}
        >
          Confirm physical check
        </button>
        {component.countCheck?.date && (
          <button
            type="button"
            className="text-button"
            onClick={() =>
              onChange({ countCheck: { ...component.countCheck, confidence: 'unverified' } })
            }
          >
            Mark unverified
          </button>
        )}
      </div>
      <p className="small muted">
        Confirm only after checking the parts in storage, then save the component. An exact number
        imported from an order is unverified until checked.
      </p>
      <Notice error>{error}</Notice>
    </section>
  );
}
