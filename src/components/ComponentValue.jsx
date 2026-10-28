import { componentValue } from '../lib/component-value';

export default function ComponentValue({ component }) {
  const result = componentValue(component);
  return (
    <td className={`value-cell${result ? '' : ' value-missing'}`}>
      {result ? (
        <div
          className="component-value"
          title={
            result.source === 'description'
              ? `From the saved name or description. Set a ${result.label} attribute to override.`
              : `Saved ${result.label.toLowerCase()} attribute`
          }
        >
          <strong>{result.value}</strong>
          <small>{result.label}</small>
        </div>
      ) : (
        <span className="muted" aria-label="Value not set">
          —
        </span>
      )}
    </td>
  );
}
