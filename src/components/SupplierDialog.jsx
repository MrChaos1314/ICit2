import { useState } from 'react';
import { RefreshCw, Square, ExternalLink } from 'lucide-react';
import { Modal, Field, Notice, Busy } from './common';
import { PROVIDERS, supplierTarget, cachedSupplier } from '../lib/supplier-refresh';
import { stockLabel } from '../lib/model';
import SupplierData from './SupplierData';

export default function SupplierDialog({
  components,
  refreshState,
  onClose,
  onEdit,
  onWarningResolve,
  today,
}) {
  const { preferences, updatePreferences, progress, running, error, refresh, cancel } =
    refreshState;
  const [limit, setLimit] = useState(100);
  return (
    <Modal
      title="Supplier updates"
      subtitle="Availability and quantities at the supplier, alongside your own inventory."
      wide
      className="supplier-modal"
      onClose={onClose}
    >
      <div className="modal-body">
        <div className="supplier-controls">
          <Field label="Provider to refresh">
            <select
              disabled={running}
              value={preferences.provider}
              onChange={(e) => updatePreferences({ provider: e.target.value })}
            >
              <option value="per-part">Each component’s supplier</option>
              {PROVIDERS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>
          <button
            className="button primary"
            disabled={running || !components.length}
            onClick={() => refresh()}
          >
            <RefreshCw size={17} />
            Refresh all
          </button>
          {running && (
            <button className="button secondary" onClick={cancel}>
              <Square size={15} />
              Stop refresh
            </button>
          )}
        </div>
        <label className="check-label top-space">
          <input
            type="checkbox"
            checked={preferences.onOpen}
            onChange={(e) => updatePreferences({ onOpen: e.target.checked })}
          />
          Refresh once when I open this inventory
        </label>
        <p className="small muted top-space">
          Default: off. When enabled, runs once after unlocking. Changing the provider or this
          setting does not fetch anything. Saved with this inventory and shared with its copies.
          There is no scheduled refresh.
        </p>
        <Notice>
          Refresh all covers the entire inventory. LCSC needs its part number or product link;
          Mouser and DigiKey need product links. Refresh also updates categories unless you chose
          one manually, and saves product images offline. Your own photos stay preferred. Review
          other fetched details in a component’s Supplier tab. Accept a warning or set an expected
          availability date to pause it; changed conditions can warn again.
        </Notice>
        {running && (
          <Busy>
            Checking {progress?.completed || 0} / {progress?.total || components.length}
            {progress?.name ? ` · ${progress.name}` : ''}
          </Busy>
        )}
        {progress && !running && (
          <Notice>
            {progress.cancelled ? 'Refresh stopped. ' : 'Refresh finished. '}
            {progress.updated} updated · {progress.failed} failed · {progress.skipped} skipped
            {progress.cancelled ? ` · ${progress.total - progress.completed} remaining` : ''}. Saved
            results remain available offline.
          </Notice>
        )}
        <Notice error>{error}</Notice>
        <div className="supplier-rows">
          {components.slice(0, limit).map((c) => {
            const target = supplierTarget(c, preferences.provider),
              data = cachedSupplier(c, preferences.provider);
            return (
              <article
                className="supplier-row"
                key={c.id}
                aria-label={`Supplier data for ${c.name}`}
              >
                <div>
                  <strong>{c.name}</strong>
                  <p className="small muted">
                    {c.mpn || c.supplierPart} · You own: {stockLabel(c)}
                  </p>
                  <button className="text-button" onClick={() => onEdit(c)}>
                    Edit component <ExternalLink size={13} />
                  </button>
                </div>
                <div>
                  {target.error ? (
                    <p className="small muted">{target.error}</p>
                  ) : (
                    <SupplierData
                      data={data}
                      resolutions={c.warningResolutions}
                      today={today}
                      onResolve={(action, signature) =>
                        onWarningResolve(c.id, target.provider, action, signature)
                      }
                    />
                  )}
                </div>
                <button
                  className="button secondary small-button"
                  aria-label={`Refresh supplier for ${c.name}`}
                  disabled={running || !!target.error}
                  onClick={() => refresh([c.id])}
                >
                  <RefreshCw size={15} />
                  Refresh
                </button>
              </article>
            );
          })}
        </div>
        {components.length > limit && (
          <button className="button secondary top-space" onClick={() => setLimit((n) => n + 100)}>
            Show 100 more components
          </button>
        )}
        {!components.length && (
          <Notice>Add or import components to refresh their supplier information.</Notice>
        )}
      </div>
      <footer className="modal-footer">
        <span className="spacer" />
        <button className="button secondary" onClick={onClose}>
          Done
        </button>
      </footer>
    </Modal>
  );
}
