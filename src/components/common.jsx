import { useEffect, useRef } from 'react';
import { X, LoaderCircle, Info, ExternalLink } from 'lucide-react';
import { safeUrl } from '../lib/model';

export function Modal({ title, subtitle, children, onClose, wide = false, className = '' }) {
  const ref = useRef();
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.querySelector('input,select,button,textarea')?.focus();
    const handler = (e) => {
      if (e.key === 'Escape') close.current();
      if (e.key !== 'Tab') return;
      const nodes = [
        ...ref.current.querySelectorAll(
          'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href]',
        ),
      ].filter((el) => el.getClientRects().length);
      if (!nodes.length) return;
      if (!ref.current.contains(document.activeElement)) {
        e.preventDefault();
        nodes[e.shiftKey ? nodes.length - 1 : 0].focus();
        return;
      }
      if (e.shiftKey && document.activeElement === nodes[0]) {
        e.preventDefault();
        nodes.at(-1).focus();
      }
      if (!e.shiftKey && document.activeElement === nodes.at(-1)) {
        e.preventDefault();
        nodes[0].focus();
      }
    };
    document.addEventListener('keydown', handler);
    return () => {
      document.removeEventListener('keydown', handler);
      previous?.focus();
    };
  }, []);
  return (
    <div className="modal-backdrop">
      <section
        ref={ref}
        className={`modal ${wide ? 'wide' : ''} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className="modal-header">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-button" aria-label="Close dialog" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
export function Field({ label, help, children, className = '' }) {
  return (
    <label className={`field ${className}`}>
      <span className="field-label">
        {label}
        {help && (
          <span className="help" tabIndex={0} role="note" aria-label={help}>
            <Info size={14} />
            <span className="tooltip">{help}</span>
          </span>
        )}
      </span>
      {children}
    </label>
  );
}
export function Busy({ children = 'Working…' }) {
  return (
    <span className="busy">
      <LoaderCircle size={16} className="spin" />
      {children}
    </span>
  );
}
export function Notice({ children, error = false }) {
  return children ? (
    <div className={`notice ${error ? 'error' : ''}`} role={error ? 'alert' : 'status'}>
      {children}
    </div>
  ) : null;
}
export function External({ url, children }) {
  const safe = safeUrl(url);
  return safe ? (
    <a
      href={safe}
      target="_blank"
      rel="noopener noreferrer"
      onClick={
        window.icitDesktop
          ? (e) => {
              e.preventDefault();
              window.icitDesktop.openExternal(safe).catch(console.error);
            }
          : undefined
      }
    >
      {children}
      <ExternalLink size={13} />
    </a>
  ) : (
    <span>{children}</span>
  );
}
export function Brand({ large = false }) {
  return (
    <div className={`brand ${large ? 'large' : ''}`}>
      <span className="brand-icon">
        <img src="./icon.svg" alt="Circuit eye with a 2-shaped pupil highlight" />
      </span>
      <span>
        ICit<span className="brand-two">2</span>
      </span>
    </div>
  );
}
