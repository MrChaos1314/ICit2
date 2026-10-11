import { useEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Busy, Notice } from './common';
GlobalWorkerOptions.workerSrc = workerUrl;

export default function PdfPreview({ file }) {
  const canvas = useRef(),
    [doc, setDoc] = useState(null),
    [page, setPage] = useState(1),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(true);
  useEffect(() => {
    let active = true;
    setDoc(null);
    setPage(1);
    setError('');
    setBusy(true);
    const task = getDocument({
      data: new Uint8Array(file.data),
      isEvalSupported: false,
      useSystemFonts: true,
      useWasm: false,
      useWorkerFetch: false,
    });
    task.onPassword = () => {
      if (active) {
        setError('This PDF needs a password. Download it to open in a PDF reader.');
        setBusy(false);
      }
      task.destroy();
    };
    task.promise
      .then((value) => {
        if (active) setDoc(value);
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
          setBusy(false);
        }
      });
    return () => {
      active = false;
      task.destroy();
    };
  }, [file.id]);
  useEffect(() => {
    if (!doc) return;
    let active = true,
      renderTask;
    setBusy(true);
    setError('');
    doc
      .getPage(page)
      .then((p) => {
        if (!active) return;
        const natural = p.getViewport({ scale: 1 }),
          viewport = p.getViewport({
            scale: Math.min(2, 1500 / Math.max(natural.width, natural.height)),
          });
        canvas.current.width = viewport.width;
        canvas.current.height = viewport.height;
        renderTask = p.render({ canvasContext: canvas.current.getContext('2d'), viewport });
        return renderTask.promise;
      })
      .then(() => {
        if (active) setBusy(false);
      })
      .catch((e) => {
        if (active && e.name !== 'RenderingCancelledException') {
          setError(e.message);
          setBusy(false);
        }
      });
    return () => {
      active = false;
      renderTask?.cancel();
    };
  }, [doc, page]);
  return (
    <>
      {busy && <Busy>Rendering PDF…</Busy>}
      <Notice error>{error}</Notice>
      <div className="pdf-stage">
        <canvas ref={canvas} role="img" aria-label={`PDF preview of ${file.name}, page ${page}`} />
      </div>
      {doc && (
        <div className="preview-tools">
          <button
            type="button"
            className="text-button"
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous PDF page
          </button>
          <span>
            Page {page} / {doc.numPages}
          </span>
          <button
            type="button"
            className="text-button"
            disabled={page === doc.numPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next PDF page
          </button>
        </div>
      )}
    </>
  );
}
