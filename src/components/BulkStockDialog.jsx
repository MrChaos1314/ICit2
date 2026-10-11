import { useRef, useState } from 'react';
import { Modal, Notice, Busy } from './common';
import { stockLabel } from '../lib/model';
import { emptyStock } from '../lib/bulk-stock';

export default function BulkStockDialog({ components, onApply, onClose }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const applying = useRef(false);
  const close = () => {
    if (!applying.current) onClose();
  };
  return (
    <Modal
      title="Mark selected components out of stock"
      subtitle={`${components.length} components selected`}
      onClose={close}
    >
      <div className="modal-body">
        <p>
          Set owned quantities to 0 and approximate levels to Empty. Component details, files, and
          supplier availability stay in your library.
        </p>
        <ul className="bulk-stock-review" aria-label="Stock changes to apply">
          {components.map((c) => (
            <li key={c.id}>
              <div>
                <strong>{c.name}</strong>
                <small className="muted">
                  {[c.mpn, c.supplierPart].filter(Boolean).join(' · ')}
                </small>
              </div>
              <span>
                {stockLabel(c)} →{' '}
                <strong>{stockLabel({ ...c, stock: emptyStock(c.stock) })}</strong>
              </span>
            </li>
          ))}
        </ul>
        <Notice error>{error}</Notice>
      </div>
      <footer className="modal-footer">
        <button className="button secondary" disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          className="button primary"
          disabled={busy}
          onClick={async () => {
            if (applying.current) return;
            applying.current = true;
            setBusy(true);
            setError('');
            try {
              await onApply(components);
            } catch (e) {
              setError(e.message);
            } finally {
              applying.current = false;
              setBusy(false);
            }
          }}
        >
          {busy ? <Busy>Saving…</Busy> : `Mark ${components.length} out of stock`}
        </button>
      </footer>
    </Modal>
  );
}
