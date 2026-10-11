export function convertPreview(file, options = {}, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    const cleanup = () => {
      clearTimeout(timer);
      worker.terminate();
      signal?.removeEventListener('abort', abort);
    };
    const abort = () => {
      cleanup();
      reject(new DOMException('Preview cancelled', 'AbortError'));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(
        new Error('Preview timed out. Download this file to open it in your CAD application.'),
      );
    }, 45000);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }) => {
      cleanup();
      data.error ? reject(new Error(data.error)) : resolve(data.result);
    };
    worker.onerror = () => {
      cleanup();
      reject(
        new Error('The preview could not be loaded. You can still download the original file.'),
      );
    };
    worker.postMessage({ file: { name: file.name, data: file.data }, options });
  });
}
