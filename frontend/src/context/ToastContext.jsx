import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

const ToastContext = createContext(null);
const STYLES = {
  success: ['bg-success-50 border-success-600/30 text-success-600', CheckCircle2],
  error: ['bg-danger-50 border-danger-600/30 text-danger-600', AlertCircle],
  info: ['bg-primary-50 border-primary-600/30 text-primary-700', Info],
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const id = useRef(0);

  const dismiss = useCallback((tid) => setToasts((t) => t.filter((x) => x.id !== tid)), []);
  const push = useCallback((type, message) => {
    const tid = ++id.current;
    setToasts((t) => [...t, { id: tid, type, message }]);
    setTimeout(() => dismiss(tid), 5000);
  }, [dismiss]);

  const api = useMemo(() => ({
    success: (m) => push('success', m),
    error: (m) => push('error', m),
    info: (m) => push('info', m),
  }), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" className="no-print fixed bottom-4 right-4 z-[100] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2">
        {toasts.map((t) => {
          const [cls, Icon] = STYLES[t.type];
          return (
            <div key={t.id} role="status" className={`flex items-start gap-2 rounded-lg border bg-white p-3 shadow-lg ${cls}`}>
              <Icon size={18} className="mt-0.5 shrink-0" aria-hidden />
              <p className="flex-1 text-sm text-ink">{t.message}</p>
              <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-muted hover:text-ink"><X size={16} /></button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
};
