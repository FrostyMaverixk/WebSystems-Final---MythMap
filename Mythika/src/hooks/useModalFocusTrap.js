import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex="0"]';

const activeTrapStack = [];

export function useModalFocusTrap(isOpen, onClose, { allowEscape = true } = {}) {
  const containerRef = useRef(null);
  const restoreRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const allowEscapeRef = useRef(allowEscape);
  onCloseRef.current = onClose;
  allowEscapeRef.current = allowEscape;

  useEffect(() => {
    if (!isOpen) return undefined;
    const token = Symbol('modal-trap');
    activeTrapStack.push(token);
    restoreRef.current = document.activeElement;

    const rafId = requestAnimationFrame(() => {
      const container = containerRef.current;
      if (!container || container.contains(document.activeElement)) return;
      const preferred = container.querySelector('[data-autofocus]:not([disabled])');
      const target =
        (preferred && preferred.getClientRects().length > 0 ? preferred : null) ||
        [...container.querySelectorAll(FOCUSABLE_SELECTOR)].find(
          (node) => !node.disabled && node.getClientRects().length > 0
        );
      target?.focus();
    });

    const onKeyDown = (event) => {
      if (activeTrapStack[activeTrapStack.length - 1] !== token) return;
      const container = containerRef.current;
      if (!container) return;

      if (event.key === 'Escape' && allowEscapeRef.current) {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }

      if (event.key !== 'Tab') return;
      const nodes = [...container.querySelectorAll(FOCUSABLE_SELECTOR)].filter(
        (node) => !node.disabled && node.getClientRects().length > 0
      );
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];

      if (event.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !container.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      const idx = activeTrapStack.lastIndexOf(token);
      if (idx !== -1) activeTrapStack.splice(idx, 1);
      cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', onKeyDown);
      const prev = restoreRef.current;
      if (prev && prev.isConnected && typeof prev.focus === 'function') {
        prev.focus();
      }
    };
  }, [isOpen]);

  return containerRef;
}
