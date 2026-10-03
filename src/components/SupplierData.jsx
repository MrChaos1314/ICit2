import { supplierStockLabel } from '../lib/supplier-stock';
import { External } from './common';

export default function SupplierData({ data, compact = false }) {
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
      {data.error && (
        <span className="text-danger small">
          Refresh failed{compact ? ' — previous data may be stale' : `: ${data.error}`}
        </span>
      )}
      {!compact && (
        <>
          {data.attemptedAt && data.error && (
            <small>Last attempt {new Date(data.attemptedAt).toLocaleString()}</small>
          )}
          {data.notes?.map((note, i) => (
            <small key={i}>{note}</small>
          ))}
          <External url={data.url}>Open supplier page</External>
        </>
      )}
    </div>
  );
}
