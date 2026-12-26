import React, { useCallback, useEffect, useRef, useState } from 'react';

export type ToastMessage = { type: 'success' | 'error'; text: string };

/** Toast state that clears itself. Errors stay a little longer so they can be read. */
export function useToast(successMs = 4000, errorMs = 7000) {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setToast(null);
  }, []);

  const showToast = useCallback((msg: ToastMessage) => {
    if (timer.current) clearTimeout(timer.current);
    setToast(msg);
    timer.current = setTimeout(() => setToast(null), msg.type === 'error' ? errorMs : successMs);
  }, [successMs, errorMs]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return { toast, showToast, clear };
}

/** Fixed top-right toast; renders nothing when there is no message. */
export const Toast: React.FC<{ toast: ToastMessage | null; onClose: () => void }> = ({ toast, onClose }) => {
  if (!toast) return null;
  const ok = toast.type === 'success';
  return (
    <div role="status" aria-live="polite"
      className={`fixed top-4 right-4 z-[60] max-w-md flex items-start gap-3 px-4 py-3 rounded-lg shadow-lg border text-sm ${
        ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
      <span className="font-semibold">{ok ? '✓' : '!'}</span>
      <span className="flex-1">{toast.text}</span>
      <button onClick={onClose} aria-label="Dismiss" className="opacity-60 hover:opacity-100 leading-none text-lg">×</button>
    </div>
  );
};
