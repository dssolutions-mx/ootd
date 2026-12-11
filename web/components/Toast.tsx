'use client';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

interface ToastData {
  message: string;
  detail?: string;
  action?: { label: string; run: () => void };
  ms?: number;
}

const ToastContext = createContext<(t: ToastData) => void>(() => {});

/** Lives in the root layout so a toast survives the page re-render that follows a server action. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(ToastData & { key: number }) | null>(null);
  const show = useCallback((t: ToastData) => setToast({ ...t, key: Date.now() }), []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.ms ?? 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext value={show}>
      {children}
      <div role="status" aria-live="polite">
        {toast && (
          <div className="toast" key={toast.key}>
            <p>
              {toast.message}
              {toast.detail && <span>{toast.detail}</span>}
            </p>
            {toast.action && (
              <button
                type="button"
                onClick={() => {
                  toast.action!.run();
                  setToast(null);
                }}
              >
                {toast.action.label}
              </button>
            )}
            <button type="button" aria-label="Dismiss" onClick={() => setToast(null)}>
              ✕
            </button>
          </div>
        )}
      </div>
    </ToastContext>
  );
}

export const useToast = () => useContext(ToastContext);
