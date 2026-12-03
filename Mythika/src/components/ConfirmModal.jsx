import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js';

const ConfirmContext = createContext(null);

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error('useConfirm must be used within ConfirmProvider.');
  }
  return ctx;
}

export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);
  const resolverRef = useRef(null);

  const finish = useCallback((accepted) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setRequest(null);
    resolve?.(Boolean(accepted));
  }, []);

  const confirm = useCallback(
    ({
      eyebrow = 'CONFIRM ACTION',
      title = 'Are you sure?',
      message = '',
      confirmLabel = 'Confirm',
      cancelLabel = 'Cancel',
      danger = false,
    } = {}) => {
      if (resolverRef.current) {
        resolverRef.current(false);
        resolverRef.current = null;
      }
      return new Promise((resolve) => {
        resolverRef.current = resolve;
        setRequest({ eyebrow, title, message, confirmLabel, cancelLabel, danger });
      });
    },
    []
  );

  useEffect(() => {
    return () => {
      if (resolverRef.current) {
        resolverRef.current(false);
        resolverRef.current = null;
      }
    };
  }, []);

  const handleClose = useCallback(() => finish(false), [finish]);
  const containerRef = useModalFocusTrap(Boolean(request), handleClose);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && (
        <div
          id="confirm-dialog"
          className="overlay confirm-overlay"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
          aria-describedby="confirm-message"
          ref={containerRef}
          onClick={(event) => {
            if (event.target === event.currentTarget) finish(false);
          }}
        >
          <section className="panel confirm-panel">
            <button
              type="button"
              className="close-button"
              aria-label="Close confirmation"
              onClick={() => finish(false)}
            >
              ×
            </button>
            <p className="eyebrow">{request.eyebrow}</p>
            <h2 id="confirm-title">{request.title}</h2>
            <p id="confirm-message" className="confirm-message">
              {request.message}
            </p>
            <div className="confirm-actions">
              <button type="button" onClick={() => finish(false)}>
                {request.cancelLabel}
              </button>
              <button
                type="button"
                className={request.danger ? 'confirm-danger-button' : 'accent-button'}
                onClick={() => finish(true)}
              >
                {request.confirmLabel}
              </button>
            </div>
          </section>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
