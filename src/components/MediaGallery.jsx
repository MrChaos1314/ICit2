import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FileQuestion } from 'lucide-react';
import { mediaFiles, previewType } from '../lib/preview/files';
import { download } from '../lib/storage';
import { Busy, Notice } from './common';
import ResourceIcon from './ResourceIcon';
import CadMatchBadge from './CadMatchBadge';
import { cadMatchFor } from '../lib/kicad-matching';
const ModelPreview = lazy(() => import('./ModelPreview'));
const KicadPreview = lazy(() => import('./KicadPreview'));
const PdfPreview = lazy(() => import('./PdfPreview'));

function Picture({ file }) {
  const [src, setSrc] = useState(''),
    [zoom, setZoom] = useState(1),
    [error, setError] = useState('');
  useEffect(() => {
    const mime = /\.svg$/i.test(file.name) ? 'image/svg+xml' : file.mime;
    const url = URL.createObjectURL(new Blob([file.data], { type: mime }));
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file.id]);
  return (
    <>
      <Notice error>{error}</Notice>
      <div className="picture-stage">
        <img
          alt={`Preview of ${file.name}`}
          src={src || undefined}
          onError={() =>
            setError(
              'This image could not be displayed. Download the original to open it externally.',
            )
          }
          style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}
        />
      </div>
      <div className="preview-tools">
        <button
          type="button"
          className="text-button"
          disabled={zoom === 1}
          onClick={() => setZoom(1)}
        >
          Fit image
        </button>
        <button type="button" className="text-button" onClick={() => setZoom(zoom === 1 ? 2 : 1)}>
          {zoom === 1 ? 'Zoom image' : 'Reset image zoom'}
        </button>
      </div>
    </>
  );
}
export default function MediaGallery({
  files,
  initialId,
  preferredSymbol,
  activeId,
  onSelect,
  component,
}) {
  const sorted = useMemo(() => mediaFiles(files), [files]),
    [internalId, setInternalId] = useState(initialId || sorted[0]?.id);
  const selected = activeId ?? internalId,
    setSelected = onSelect || setInternalId;
  const index = Math.max(
      0,
      sorted.findIndex((f) => f.id === selected),
    ),
    file = sorted[index],
    type = file && previewType(file);
  useEffect(() => {
    if (initialId) setSelected(initialId);
  }, [initialId]);
  const move = (delta) => setSelected(sorted[(index + delta + sorted.length) % sorted.length]?.id);
  if (!file)
    return (
      <Notice>
        Attach images, footprints, schematics, or 3D files in Files & CAD to preview them here.
      </Notice>
    );
  return (
    <section
      className="media-gallery"
      aria-label="Component media viewer"
      onKeyDown={(e) => {
        if (
          ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          sorted.length < 2
        )
          return;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          move(e.key === 'ArrowRight' ? 1 : -1);
        }
      }}
      tabIndex={0}
    >
      <div className="media-nav">
        <ResourceIcon resource={file} size={20} />
        <button
          type="button"
          className="icon-button"
          aria-label="Previous media"
          disabled={sorted.length < 2}
          onClick={() => move(-1)}
        >
          <ChevronLeft />
        </button>
        <label className="media-selection">
          <span className="small muted">
            {file.kind} · {index + 1} / {sorted.length}
          </span>
          <select
            aria-label="Preview file"
            value={file.id}
            onChange={(e) => setSelected(e.target.value)}
          >
            {sorted.map((f) => (
              <option key={f.id} value={f.id}>
                {f.kind} · {f.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="icon-button"
          aria-label="Next media"
          disabled={sorted.length < 2}
          onClick={() => move(1)}
        >
          <ChevronRight />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={`Download preview ${file.name}`}
          onClick={() => download(file.data, file.name, file.mime)}
        >
          <Download size={18} />
        </button>
      </div>
      {['Footprint', '3D model'].includes(file.kind) && (
        <div className="media-match">
          <CadMatchBadge match={cadMatchFor(component, file.id)} />
          <span className="small muted">{cadMatchFor(component, file.id).basis}</span>
        </div>
      )}
      <div className="media-content" key={file.id}>
        <Suspense fallback={<Busy>Loading viewer…</Busy>}>
          {type === 'image' ? (
            <Picture file={file} />
          ) : type === 'kicad' ? (
            <KicadPreview file={file} preferredSymbol={preferredSymbol} />
          ) : type === 'pdf' ? (
            <PdfPreview file={file} />
          ) : type === 'model' ? (
            <ModelPreview file={file} />
          ) : (
            <div className="preview-unavailable">
              <FileQuestion size={32} />
              <strong>No preview for this format yet</strong>
              <p>
                Download the original to open it in its design application. For Altium or legacy
                schematics, attach an SVG or PDF export. For other 3D formats, attach a STEP, STL,
                or OBJ export.
              </p>
            </div>
          )}
        </Suspense>
      </div>
      <small className="muted">
        Use ← → to switch files. Previews use embedded files and work offline.
      </small>
    </section>
  );
}
