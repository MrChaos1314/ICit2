import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Search } from 'lucide-react';
import catalog from '../data/kicad-index.json';
import { findKiCadMatches, fetchKiCadBundle, cadMatchLabel } from '../lib/kicad-matching';
import { Busy, Field, Notice, External } from './common';
import CadMatchBadge from './CadMatchBadge';

export default function KicadMatcher({ component, busy, setBusy, onAdd }) {
  const [query, setQuery] = useState(''),
    [selected, setSelected] = useState(''),
    [message, setMessage] = useState(''),
    [error, setError] = useState(''),
    [fetching, setFetching] = useState(false);
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  const candidates = useMemo(
    () => findKiCadMatches(component, catalog, query),
    [
      component.mpn,
      component.name,
      component.manufacturer,
      component.package,
      component.category,
      component.kicad?.footprint,
      query,
    ],
  );
  const candidate = candidates.find((c) => c.reference === selected) || candidates[0];
  return (
    <section className="kicad-matcher" aria-label="KiCad footprint and model matching">
      <h3>Matching footprints & 3D models</h3>
      <p className="small muted">
        Suggestions use the bundled KiCad {catalog.version} library index. Downloads start when you
        choose Fetch. A package suggestion is a nearest match until its dimensions and pinout are
        checked.
      </p>
      <Field label="Search KiCad footprints">
        <div className="search-box">
          <Search size={17} />
          <input
            value={query}
            disabled={busy}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected('');
            }}
            placeholder="Use the suggestions, or search SOIC-8, QFN-56…"
          />
        </div>
      </Field>
      {candidate ? (
        <>
          <Field label="KiCad footprint candidate">
            <select
              aria-label="KiCad footprint candidate"
              value={candidate.reference}
              disabled={busy}
              onChange={(e) => setSelected(e.target.value)}
            >
              {candidates.map((c) => (
                <option key={c.reference} value={c.reference}>
                  {c.reference} · {cadMatchLabel(c)}
                </option>
              ))}
            </select>
          </Field>
          <div className="cad-candidate">
            <CadMatchBadge match={candidate} />
            <p className="small">{candidate.basis}</p>
          </div>
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={async () => {
              const controller = new AbortController();
              request.current = controller;
              setBusy(true);
              setFetching(true);
              setError('');
              setMessage('');
              try {
                const result = await fetchKiCadBundle(component, candidate, {
                  signal: controller.signal,
                });
                controller.signal.throwIfAborted();
                onAdd(result);
                setMessage(
                  `${result.files.length} files ready. Save the component to keep them in the encrypted inventory.${result.warnings.length ? ` ${result.warnings.join(' ')}` : ''}`,
                );
              } catch (e) {
                if (!controller.signal.aborted) setError(e.message);
              } finally {
                setBusy(false);
                setFetching(false);
                request.current = null;
              }
            }}
          >
            {fetching ? (
              <Busy>Fetching footprint and 3D model…</Busy>
            ) : (
              <>
                <Download size={16} />
                Fetch footprint + 3D models
              </>
            )}
          </button>
        </>
      ) : (
        <Notice>
          No matching footprints found. Add a package or search a KiCad library name; no substitute
          is selected automatically.
        </Notice>
      )}
      <Notice>{message}</Notice>
      <Notice error>{error}</Notice>
      <p className="small muted">
        Models follow the footprint’s own references. A missing model leaves the footprint
        available.{' '}
        <External url="https://gitlab.com/kicad/libraries">KiCad library sources</External> ·{' '}
        <External url="https://www.kicad.org/libraries/license/">Library license</External>
      </p>
    </section>
  );
}
