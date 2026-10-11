import { useState } from 'react';
import { RefreshCw, Square } from 'lucide-react';
import { Modal, Field, Notice, Busy } from './common';
import { PROVIDERS } from '../lib/supplier-refresh';

export default function LibraryRefreshDialog({
  kind,
  components,
  filtered,
  selected,
  refreshState,
  onClose,
  onEdit,
}) {
  const [scope, setScope] = useState(selected.length ? 'selected' : 'filtered');
  const [provider, setProvider] = useState('per-part');
  const [options, setOptions] = useState({
    images: true,
    datasheets: true,
    kicad: true,
    nearest: false,
    replaceManual: false,
  });
  const [limit, setLimit] = useState(100);
  const { running, progress, error, refresh, cancel } = refreshState;
  const rows = scope === 'selected' ? selected : scope === 'filtered' ? filtered : components;
  const categories = kind === 'categories';
  const title = categories ? 'Refresh categories' : 'Refresh resources';
  const option = (key, label) => (
    <label className="check-label" key={key}>
      <input
        type="checkbox"
        checked={options[key]}
        disabled={running}
        onChange={(e) => setOptions((o) => ({ ...o, [key]: e.target.checked }))}
      />
      {label}
    </label>
  );
  return (
    <Modal
      title={title}
      subtitle="Load or refresh multiple components in one pass."
      wide
      onClose={onClose}
    >
      <div className="modal-body">
        <div className="form-grid">
          <Field label="Components to refresh">
            <select value={scope} disabled={running} onChange={(e) => setScope(e.target.value)}>
              <option value="selected" disabled={!selected.length}>
                Selected components ({selected.length})
              </option>
              <option value="filtered">Current search and filters ({filtered.length})</option>
              <option value="all">Entire inventory ({components.length})</option>
            </select>
          </Field>
          <Field label="Provider">
            <select
              value={provider}
              disabled={running}
              onChange={(e) => setProvider(e.target.value)}
            >
              <option value="per-part">Each component’s supplier</option>
              {PROVIDERS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>
        </div>
        <div className="library-refresh-options">
          {categories ? (
            option('replaceManual', 'Replace manually chosen categories too')
          ) : (
            <>
              {option('images', 'Supplier images')}
              {option('datasheets', 'Datasheet links and local PDFs')}
              {option('kicad', 'KiCad footprints and referenced 3D models')}
              {options.kicad &&
                option('nearest', 'Include nearest KiCad matches when no exact match exists')}
            </>
          )}
        </div>
        <Notice>
          {categories
            ? 'Fetches supplier categories while keeping manual choices unless you enable replacement. Owned stock and package details stay unchanged.'
            : 'Saves files in your encrypted inventory. Existing photos and local files are kept. KiCad uses exact or saved library matches by default; nearest matches are labeled for review. Supplier websites may block downloads, especially in a browser.'}
        </Notice>
        <p className="small muted">
          Nothing is fetched until you start. Stop or close this window to cancel remaining
          requests; completed results stay saved.
        </p>
        <div className="button-row">
          <button
            className="button primary"
            disabled={
              running ||
              !rows.length ||
              (!categories && !options.images && !options.datasheets && !options.kicad)
            }
            onClick={() =>
              refresh(
                kind,
                rows.map((c) => c.id),
                provider,
                options,
              )
            }
          >
            <RefreshCw size={16} />
            {`Refresh ${rows.length} component${rows.length === 1 ? '' : 's'}`}
          </button>
          {running && (
            <button className="button secondary" onClick={cancel}>
              <Square size={16} />
              Stop refresh
            </button>
          )}
        </div>
        {running && (
          <Busy>
            {progress?.completed || 0} / {progress?.total || rows.length}
            {progress?.name ? ` · ${progress.name}` : ''}
          </Busy>
        )}
        {progress && !running && (
          <Notice>
            {progress.cancelled ? 'Refresh stopped.' : 'Refresh finished.'} {progress.updated}{' '}
            updated · {progress.failed} failed · {progress.skipped} skipped
            {progress.cancelled ? ` · ${progress.total - progress.completed} remaining` : ''}.
          </Notice>
        )}
        <Notice error>{error}</Notice>
        <div className="library-refresh-results">
          {progress?.results.slice(0, limit).map((r) => (
            <article key={r.id}>
              <div>
                <strong>{r.name}</strong>
                <span className="package-tag">{r.status}</span>
              </div>
              {r.message && <p className="small muted">{r.message}</p>}
              <button
                className="text-button"
                disabled={running || !components.some((c) => c.id === r.id)}
                onClick={() => onEdit(r.id)}
              >
                {categories ? 'Review category' : 'Review files & CAD'}
              </button>
            </article>
          ))}
        </div>
        {progress?.results.length > limit && (
          <button className="button secondary top-space" onClick={() => setLimit((n) => n + 100)}>
            Show 100 more results
          </button>
        )}
      </div>
      <footer className="modal-footer">
        <span className="spacer" />
        <button className="button secondary" onClick={onClose}>
          {running ? 'Stop and close' : 'Done'}
        </button>
      </footer>
    </Modal>
  );
}
