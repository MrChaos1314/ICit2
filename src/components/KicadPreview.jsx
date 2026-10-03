import { useEffect, useState } from 'react';
import { convertPreview } from '../lib/preview/convert';
import { Busy, Notice } from './common';

export default function KicadPreview({ file, preferredSymbol }) {
  const [drawing, setDrawing] = useState(null),
    [error, setError] = useState(''),
    [symbol, setSymbol] = useState(preferredSymbol || ''),
    [unit, setUnit] = useState(1),
    [zoom, setZoom] = useState(1);
  useEffect(() => {
    const controller = new AbortController();
    setDrawing(null);
    setError('');
    setZoom(1);
    convertPreview(file, { symbol, unit }, controller.signal)
      .then(setDrawing)
      .catch((e) => {
        if (e.name !== 'AbortError') setError(e.message);
      });
    return () => controller.abort();
  }, [file.id, symbol, unit]);
  return (
    <>
      <Notice error>{error}</Notice>
      {!drawing && !error && <Busy>Drawing KiCad preview…</Busy>}
      {drawing && (
        <>
          <div className="preview-tools">
            {drawing.symbols.length > 0 && (
              <label>
                Symbol{' '}
                <select
                  aria-label="Preview symbol"
                  value={drawing.symbol}
                  onChange={(e) => {
                    setSymbol(e.target.value);
                    setUnit(1);
                  }}
                >
                  {drawing.symbols.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            )}
            {drawing.units.length > 1 && (
              <label>
                Unit{' '}
                <select
                  aria-label="Preview symbol unit"
                  value={drawing.units.includes(unit) ? unit : drawing.units[0]}
                  onChange={(e) => setUnit(Number(e.target.value))}
                >
                  {drawing.units.map((u) => (
                    <option key={u}>{u}</option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="button"
              className="text-button"
              aria-label="Zoom out drawing"
              disabled={zoom <= 1}
              onClick={() => setZoom(Math.max(1, zoom / 1.5))}
            >
              −
            </button>
            <span>{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className="text-button"
              aria-label="Zoom in drawing"
              disabled={zoom >= 8}
              onClick={() => setZoom(Math.min(8, zoom * 1.5))}
            >
              +
            </button>
            <button type="button" className="text-button" onClick={() => setZoom(1)}>
              Fit drawing
            </button>
          </div>
          <div className="drawing-stage">
            <svg
              role="img"
              aria-label={`KiCad preview of ${file.name}`}
              viewBox={drawing.viewBox.join(' ')}
              style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}
              xmlns="http://www.w3.org/2000/svg"
            >
              {drawing.shapes.map((s, i) =>
                s.type === 'text' ? (
                  <text
                    key={i}
                    x={s.x}
                    y={s.y}
                    fontSize={s.size}
                    fill={s.color}
                    textAnchor="middle"
                    dominantBaseline="middle"
                  >
                    {s.text}
                  </text>
                ) : (
                  <path
                    key={i}
                    d={s.d}
                    stroke={s.color}
                    strokeWidth={s.width}
                    fill={s.fill}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ),
              )}
            </svg>
          </div>
          <small className="muted">
            Quick geometry preview · verify the original in KiCad before fabrication.
          </small>
          {drawing.warnings.map((w) => (
            <Notice key={w}>{w}</Notice>
          ))}
        </>
      )}
    </>
  );
}
