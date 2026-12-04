import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap.js';

const ConfirmContext = createContext(null);
const ConfirmReasonContext = createContext(null);

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error('useConfirm must be used within ConfirmProvider.');
  }
  return ctx;
}

export function useConfirmReason() {
  const ctx = useContext(ConfirmReasonContext);
  if (!ctx) {
    throw new Error('useConfirmReason must be used within ConfirmProvider.');
  }
  return ctx;
}

export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);
  const [inputValue, setInputValue] = useState('');
  const [inputError, setInputError] = useState('');
  const resolverRef = useRef(null);
  const inputValueRef = useRef(inputValue);
  const requestRef = useRef(request);
  const reasonInputRef = useRef(null);
  inputValueRef.current = inputValue;
  requestRef.current = request;

  const dismissPending = useCallback(() => {
    const pending = resolverRef.current;
    if (!pending) return;
    resolverRef.current = null;
    if (pending.mode === 'reason') {
      pending.resolve({ confirmed: false, reason: '' });
    } else {
      pending.resolve(false);
    }
  }, []);

  const finish = useCallback((accepted) => {
    const pending = resolverRef.current;
    if (!pending) {
      setRequest(null);
      return;
    }

    if (pending.mode === 'reason') {
      if (!accepted) {
        resolverRef.current = null;
        setRequest(null);
        setInputValue('');
        setInputError('');
        pending.resolve({ confirmed: false, reason: '' });
        return;
      }
      const activeRequest = requestRef.current;
      const trimmed = inputValueRef.current.trim();
      if (activeRequest?.required && !trimmed) {
        setInputError(activeRequest.requiredMessage || 'Please provide a reason before continuing.');
        reasonInputRef.current?.focus();
        return;
      }
      resolverRef.current = null;
      setRequest(null);
      setInputValue('');
      setInputError('');
      pending.resolve({ confirmed: true, reason: trimmed });
      return;
    }

    resolverRef.current = null;
    setRequest(null);
    setInputValue('');
    setInputError('');
    pending.resolve(Boolean(accepted));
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
      dismissPending();
      setInputValue('');
      setInputError('');
      return new Promise((resolve) => {
        resolverRef.current = { mode: 'confirm', resolve };
        setRequest({ mode: 'confirm', eyebrow, title, message, confirmLabel, cancelLabel, danger });
      });
    },
    [dismissPending]
  );

  const confirmWithReason = useCallback(
    ({
      eyebrow = 'CONFIRM ACTION',
      title = 'Provide a reason',
      message = '',
      inputLabel = 'Reason',
      inputPlaceholder = 'Write a short explanation…',
      initialValue = '',
      required = true,
      requiredMessage = 'Please provide a reason before continuing.',
      maxLength = 500,
      confirmLabel = 'Confirm',
      cancelLabel = 'Cancel',
      danger = false,
    } = {}) => {
      dismissPending();
      const normalizedInitial = String(initialValue || '').slice(0, maxLength);
      setInputValue(normalizedInitial);
      setInputError('');
      return new Promise((resolve) => {
        resolverRef.current = { mode: 'reason', resolve };
        setRequest({
          mode: 'reason',
          eyebrow,
          title,
          message,
          inputLabel,
          inputPlaceholder,
          required,
          requiredMessage,
          maxLength,
          confirmLabel,
          cancelLabel,
          danger,
        });
      });
    },
    [dismissPending]
  );

  useEffect(() => {
    return () => {
      dismissPending();
    };
  }, [dismissPending]);

  const handleClose = useCallback(() => finish(false), [finish]);
  const containerRef = useModalFocusTrap(Boolean(request), handleClose);

  return (
    <ConfirmContext.Provider value={confirm}>
      <ConfirmReasonContext.Provider value={confirmWithReason}>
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
              {request.mode === 'reason' && (
                <div className="confirm-reason-field">
                  <label htmlFor="confirm-reason-input">
                    {request.inputLabel}
                    <textarea
                      id="confirm-reason-input"
                      ref={reasonInputRef}
                      data-autofocus="true"
                      rows={3}
                      maxLength={request.maxLength}
                      value={inputValue}
                      placeholder={request.inputPlaceholder}
                      aria-invalid={String(Boolean(inputError))}
                      onChange={(event) => {
                        setInputValue(event.target.value);
                        if (inputError && event.target.value.trim()) setInputError('');
                      }}
                    />
                  </label>
                  <div className="confirm-reason-meta">
                    <span>
                      {inputValue.length}/{request.maxLength}
                    </span>
                  </div>
                  {inputError && (
                    <p className="confirm-field-error" role="alert">
                      {inputError}
                    </p>
                  )}
                </div>
              )}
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
      </ConfirmReasonContext.Provider>
    </ConfirmContext.Provider>
  );
}
