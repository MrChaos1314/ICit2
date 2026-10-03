import { supplierStockLabel } from '../lib/supplier-stock';
import { External } from './common';
import { supplierWarning } from '../lib/warnings';
import WarningControls from './WarningControls';

export default function SupplierData({
  data,
  compact = false,
  resolutions,
  onResolve,
  today,
  imagePending = false,
}) {
  if (!data) return <span className="small muted">Not checked</span>;
  return (
    <div className={`supplier-data ${compact ? 'compact' : ''}`}>
      <strong>
        {data.provider} · {supplierStockLabel(data)}
      </strong>
      {data.checkedAt && (
        <small>
          Checked {new Date(data.checkedAt).toLocaleString()}
          {data.error ? ' · previous result' : ''}
        </small>
      )}
      <WarningControls
        key={supplierWarning(data)?.signature || 'none'}
        warning={supplierWarning(data)}
        resolutions={resolutions}
        onResolve={onResolve}
        today={today}
        compact={compact}
      />
      {!compact && (
        <>
          {data.image?.attachmentId && (
            <small>
              {imagePending ? 'Product image ready to save' : 'Product image saved offline'}
              {data.image.status !== 'downloaded' ? ' · previous image kept' : ''}
            </small>
          )}
          {data.image?.status === 'missing' && <small>No product image found on this page.</small>}
          {data.image?.url && <External url={data.image.url}>Open supplier image</External>}
          {data.attemptedAt && data.error && (
            <small>Last attempt {new Date(data.attemptedAt).toLocaleString()}</small>
          )}
          {data.notes?.length > 0 && (
            <details>
              <summary>Supplier notes</summary>
              {data.notes.map((note, i) => (
                <small key={i}>{note}</small>
              ))}
            </details>
          )}
          <External url={data.url}>Open supplier page</External>
        </>
      )}
    </div>
  );
}
