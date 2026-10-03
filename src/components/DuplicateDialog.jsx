import { useMemo, useState } from 'react';
import { Modal, Field, Notice } from './common';
import { LEVELS, stockLabel } from '../lib/model';
import { duplicateGroups, planDuplicateMerge } from '../lib/duplicates';

function Review({ group, onMerge, onBack }) {
  const [ids, setIds] = useState(group.map((c) => c.id)),
    [keeper, setKeeper] = useState(group[0].id),
    [mode, setMode] = useState('keep'),
    [count, setCount] = useState(''),
    [level, setLevel] = useState('Unknown'),
    [separate, setSeparate] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  let plan,
    problem = '';
  try {
    plan = planDuplicateMerge(
      group.filter((c) => ids.includes(c.id)),
      keeper,
      { stockMode: mode, count: count === '' ? '' : Number(count), level, separateStock: separate },
    );
  } catch (e) {
    problem = e.message;
  }
  return (
    <>
      <button className="text-button" onClick={onBack}>
        Back to possible duplicates
      </button>
      {group.map((c) => (
        <article className="duplicate-choice" key={c.id}>
          <label className="check-label">
            <input
              type="checkbox"
              checked={ids.includes(c.id)}
              onChange={(e) => {
                setConfirmed(false);
                setIds(e.target.checked ? [...ids, c.id] : ids.filter((id) => id !== c.id));
              }}
            />
            Include {c.name}
          </label>
          <label className="check-label">
            <input
              type="radio"
              name="keeper"
              checked={keeper === c.id}
              onChange={() => {
                setKeeper(c.id);
                setConfirmed(false);
              }}
            />
            Keep this record: {c.name}
          </label>
          <p>
            {c.mpn || 'No MPN'} · {c.manufacturer || 'No manufacturer'} ·{' '}
            {c.package || 'No package'} · {stockLabel(c)} · {c.location || 'No location'}
          </p>
          <small>
            {c.supplier} {c.supplierPart} · {c.attachmentIds.length} local files · {c.links.length}{' '}
            links
          </small>
        </article>
      ))}
      <Field label="Stock after merging">
        <select
          value={mode}
          onChange={(e) => {
            setMode(e.target.value);
            setConfirmed(false);
          }}
        >
          <option value="keep">Keep only the chosen record’s stock (duplicate entry)</option>
          <option value="sum">Add quantities (separate physical stock)</option>
          <option value="count">Enter a reviewed total</option>
          <option value="level">Choose an approximate level</option>
        </select>
      </Field>
      {mode === 'sum' && (
        <label className="check-label top-space">
          <input
            type="checkbox"
            checked={separate}
            onChange={(e) => {
              setSeparate(e.target.checked);
              setConfirmed(false);
            }}
          />
          These quantities represent separate physical parts, not the same order imported twice.
        </label>
      )}
      {mode === 'count' && (
        <Field label="Reviewed total quantity">
          <input
            type="number"
            min="0"
            step="1"
            value={count}
            onChange={(e) => {
              setCount(e.target.value);
              setConfirmed(false);
            }}
          />
        </Field>
      )}
      {mode === 'level' && (
        <Field label="Remaining stock level">
          <select
            value={level}
            onChange={(e) => {
              setLevel(e.target.value);
              setConfirmed(false);
            }}
          >
            {LEVELS.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </Field>
      )}
      {plan && (
        <div className="merge-preview">
          <h3>Merge preview</h3>
          <p>
            <strong>{plan.component.name}</strong> · {stockLabel(plan.component)} ·{' '}
            {plan.component.location || 'No location'}
          </p>
          <p>
            {plan.component.attachmentIds.length} local files · {plan.component.links.length} links
            · {plan.sources.length} duplicate records removed
          </p>
          {plan.warnings.map((w) => (
            <Notice key={w}>{w}</Notice>
          ))}
          <p className="small muted">
            The chosen record keeps its main details. Other notes, attributes, locations, supplier
            references, links, and files are retained. Saved BOM selections follow the kept record
            and need review; past build receipts remain unchanged. Count confidence becomes
            unverified.
          </p>
        </div>
      )}
      <Notice error>{problem || error}</Notice>
      <label className="check-label top-space">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={!plan}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        I reviewed the identifiers, differences, and resulting stock.
      </label>
      <button
        className="button primary top-space"
        disabled={!plan || !confirmed || busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onMerge(plan, confirmed);
            onBack();
          } catch (e) {
            setError(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Merge reviewed duplicates
      </button>
    </>
  );
}
export default function DuplicateDialog({ components, onMerge, onClose }) {
  const groups = useMemo(() => duplicateGroups(components), [components]),
    [selected, setSelected] = useState(null),
    [limit, setLimit] = useState(100);
  return (
    <Modal
      title="Duplicate cleanup"
      subtitle="Review matching part numbers before combining records or stock."
      wide
      onClose={onClose}
    >
      <div className="modal-body">
        {selected ? (
          <Review group={selected} onMerge={onMerge} onBack={() => setSelected(null)} />
        ) : (
          <>
            <Notice>
              {groups.length} possible duplicate groups. A shared part number is a suggestion, not
              proof of interchangeability. Records are never merged automatically.
            </Notice>
            {groups.slice(0, limit).map((group) => (
              <article className="duplicate-choice" key={group[0].id}>
                <strong>{group.map((c) => c.name).join(' / ')}</strong>
                <p className="small muted">
                  {group.length} records · {group.map(stockLabel).join(' / ')}
                </p>
                <button className="button secondary" onClick={() => setSelected(group)}>
                  Review duplicates for {group[0].name}
                </button>
              </article>
            ))}
            {!groups.length && <p>No matching manufacturer or supplier part numbers found.</p>}
            {groups.length > limit && (
              <button className="button secondary" onClick={() => setLimit((n) => n + 100)}>
                Show 100 more groups
              </button>
            )}
          </>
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
