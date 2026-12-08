/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

export function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}

export function slugify(name) {
  return (name || 'project')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Public URL of a web deployment: the stored URL when it's a public https one, else the subdomain. */
export function deploymentUrl(dep) {
  if (!dep) return null;
  if (typeof dep.url === 'string' && dep.url.startsWith('https://')) return dep.url;
  return `https://${slugify(dep.project_name)}.hgu.app`;
}

export function stripProtocol(url) {
  return (url || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
}

export function relativeTime(dateString) {
  if (!dateString) return '';
  const diff = Date.now() - new Date(dateString).getTime();
  const s = Math.floor(diff / 1000);
  if (s < 45) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${Math.max(m, 1)}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(dateString).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function fullDate(dateString) {
  if (!dateString) return '';
  return new Date(dateString).toLocaleString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

/** Only web deployments are offered now; older APK records are hidden. */
export function isWeb(dep) {
  return (dep?.service_type || 'web').toLowerCase() === 'web';
}

/* ------------------------------------------------------------------ */
/* Icons (16px, 1.5 stroke — one consistent set)                       */
/* ------------------------------------------------------------------ */

function Svg({ children, size = 16, className, strokeWidth = 1.5 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('shrink-0', className)}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const Icon = {
  Plus: (p) => <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>,
  Search: (p) => <Svg {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>,
  External: (p) => <Svg {...p}><path d="M14 4h6v6" /><path d="M20 4 10 14" /><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" /></Svg>,
  Branch: (p) => <Svg {...p}><circle cx="6" cy="5" r="2" /><circle cx="6" cy="19" r="2" /><circle cx="18" cy="7" r="2" /><path d="M6 7v10" /><path d="M18 9c0 5-6 4-11.5 8" /></Svg>,
  Commit: (p) => <Svg {...p}><circle cx="12" cy="12" r="3" /><path d="M3 12h6M15 12h6" /></Svg>,
  Github: ({ size = 16, className }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={cx('shrink-0', className)} aria-hidden="true">
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.34-1.3-1.7-1.3-1.7-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  ),
  Refresh: (p) => <Svg {...p}><path d="M20 11a8 8 0 0 0-14.6-4.5L4 8" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16" /><path d="M20 20v-4h-4" /></Svg>,
  Stop: (p) => <Svg {...p}><rect x="6" y="6" width="12" height="12" rx="1.5" /></Svg>,
  Play: (p) => <Svg {...p}><path d="M7 5v14l11-7z" /></Svg>,
  Trash: (p) => <Svg {...p}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></Svg>,
  Dots: (p) => <Svg {...p}><circle cx="5" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="19" cy="12" r="1" fill="currentColor" /></Svg>,
  X: (p) => <Svg {...p}><path d="M6 6l12 12M18 6 6 18" /></Svg>,
  Check: (p) => <Svg {...p}><path d="m5 12 5 5L20 7" /></Svg>,
  ChevronDown: (p) => <Svg {...p}><path d="m6 9 6 6 6-6" /></Svg>,
  ChevronRight: (p) => <Svg {...p}><path d="m9 6 6 6-6 6" /></Svg>,
  ArrowLeft: (p) => <Svg {...p}><path d="M19 12H5M11 18l-6-6 6-6" /></Svg>,
  Globe: (p) => <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></Svg>,
  Lock: (p) => <Svg {...p}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Svg>,
  Logout: (p) => <Svg {...p}><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 17l-5-5 5-5M5 12h11" /></Svg>,
  Terminal: (p) => <Svg {...p}><path d="m5 8 4 4-4 4M12 17h7" /></Svg>,
  Database: (p) => <Svg {...p}><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v12c0 1.66 3.13 3 7 3s7-1.34 7-3V6" /><path d="M5 12c0 1.66 3.13 3 7 3s7-1.34 7-3" /></Svg>,
  Key: (p) => <Svg {...p}><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M16 7l3 3" /></Svg>,
  Copy: (p) => <Svg {...p}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a1 1 0 0 1 1-1h10" /></Svg>,
  Webhook: (p) => <Svg {...p}><path d="M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2" /><path d="m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06" /><path d="m12 6 3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8" /></Svg>,
  Rollback: (p) => <Svg {...p}><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></Svg>,
};

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

const BUTTON_VARIANTS = {
  primary: 'bg-neutral-100 text-neutral-950 hover:bg-white border border-transparent shadow-[inset_0_-1px_0_rgba(0,0,0,0.15)]',
  secondary: 'bg-bg-raised text-neutral-200 border border-line-strong hover:bg-bg-hover hover:text-white',
  ghost: 'text-neutral-400 hover:text-neutral-100 hover:bg-white/[0.06] border border-transparent',
  danger: 'bg-red-600 text-white hover:bg-red-500 border border-transparent',
  'danger-ghost': 'text-red-400 hover:bg-red-500/10 border border-transparent',
};

const BUTTON_SIZES = {
  xs: 'h-7 px-2 text-xs gap-1.5',
  sm: 'h-8 px-3 text-13 gap-1.5',
  md: 'h-9 px-3.5 text-sm gap-2',
  lg: 'h-10 px-4 text-sm gap-2',
  icon: 'h-8 w-8 justify-center',
};

export function Button({ variant = 'secondary', size = 'sm', loading, className, children, as: As = 'button', ...props }) {
  const disabled = props.disabled || loading;
  return (
    <As
      {...props}
      {...(As === 'button' ? { type: props.type || 'button', disabled } : {})}
      className={cx(
        'inline-flex select-none items-center whitespace-nowrap rounded-md font-medium transition-colors duration-150',
        'disabled:pointer-events-none disabled:opacity-50',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className,
      )}
    >
      {loading && <Spinner size={14} />}
      {children}
    </As>
  );
}

export function Spinner({ size = 16, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={cx('animate-spin shrink-0', className)} aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.5" fill="none" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Card({ className, children, ...props }) {
  return (
    <div {...props} className={cx('rounded-lg border border-line bg-bg-raised', className)}>
      {children}
    </div>
  );
}

/** Settings-style section: title + description, body, optional footer bar. */
export function Section({ title, description, children, footer, tone, className }) {
  return (
    <section
      className={cx(
        'overflow-hidden rounded-lg border bg-bg-raised',
        tone === 'danger' ? 'border-red-500/25' : 'border-line',
        className,
      )}
    >
      <div className="p-5 sm:p-6">
        <h2 className="text-base font-semibold tracking-tight text-neutral-100">{title}</h2>
        {description && <p className="mt-1.5 max-w-2xl text-13 text-neutral-400">{description}</p>}
        {children && <div className="mt-5">{children}</div>}
      </div>
      {footer && (
        <div
          className={cx(
            'flex min-h-[52px] flex-wrap items-center justify-between gap-3 border-t px-5 py-2.5 sm:px-6',
            tone === 'danger' ? 'border-red-500/20 bg-red-500/[0.04]' : 'border-line bg-bg',
          )}
        >
          {footer}
        </div>
      )}
    </section>
  );
}

const STATUS = {
  running: { label: 'Ready', dot: 'bg-emerald-500', text: 'text-emerald-400' },
  completed: { label: 'Ready', dot: 'bg-emerald-500', text: 'text-emerald-400' },
  success: { label: 'Ready', dot: 'bg-emerald-500', text: 'text-emerald-400' },
  failed: { label: 'Error', dot: 'bg-red-500', text: 'text-red-400' },
  stopped: { label: 'Stopped', dot: 'bg-neutral-500', text: 'text-neutral-400' },
  building: { label: 'Building', dot: 'bg-amber-400', text: 'text-amber-300', pulse: true },
  pending: { label: 'Queued', dot: 'bg-neutral-400', text: 'text-neutral-300', pulse: true },
};

export function statusInfo(status) {
  return STATUS[status] || { label: status || 'Unknown', dot: 'bg-neutral-500', text: 'text-neutral-400' };
}

export function StatusDot({ status, className }) {
  const s = statusInfo(status);
  return (
    <span className={cx('relative inline-flex h-2 w-2 shrink-0', className)}>
      {s.pulse && <span className={cx('absolute inline-flex h-full w-full animate-ping rounded-full opacity-60', s.dot)} />}
      <span className={cx('relative inline-flex h-2 w-2 rounded-full', s.dot)} />
    </span>
  );
}

export function StatusBadge({ status, className }) {
  const s = statusInfo(status);
  return (
    <span className={cx('inline-flex items-center gap-2 text-13 font-medium', s.text, className)}>
      <StatusDot status={status} />
      {s.label}
    </span>
  );
}

export function Tag({ children, tone = 'neutral', className, ...props }) {
  const tones = {
    neutral: 'border-line-strong bg-white/[0.03] text-neutral-400',
    blue: 'border-blue-500/25 bg-blue-500/10 text-blue-300',
    green: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
    red: 'border-red-500/25 bg-red-500/10 text-red-300',
  };
  return (
    <span {...props} className={cx('inline-flex h-5 items-center gap-1 rounded-full border px-2 text-2xs font-medium', tones[tone], className)}>
      {children}
    </span>
  );
}

export function PageHeader({ title, description, actions, eyebrow }) {
  return (
    <div className="border-b border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-10">
        <div className="min-w-0">
          {eyebrow}
          <h1 className="truncate text-[28px] font-semibold leading-tight tracking-[-0.03em] text-white sm:text-[32px]">{title}</h1>
          {description && <p className="mt-1.5 text-sm text-neutral-400">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Container({ className, children }) {
  return <div className={cx('mx-auto max-w-6xl px-4 sm:px-6', className)}>{children}</div>;
}

export function EmptyState({ icon, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-line-strong px-6 py-16 text-center">
      {icon && (
        <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg border border-line-strong bg-bg-raised text-neutral-400">
          {icon}
        </div>
      )}
      <h3 className="text-base font-semibold text-neutral-100">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-13 text-neutral-400">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }) {
  return (
    <div className={cx('relative overflow-hidden rounded-md bg-white/[0.04]', className)}>
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/[0.04] to-transparent" />
    </div>
  );
}

export function Notice({ tone = 'neutral', title, children, className }) {
  const tones = {
    neutral: 'border-line-strong bg-bg-raised text-neutral-300',
    red: 'border-red-500/25 bg-red-500/[0.06] text-red-200',
    green: 'border-emerald-500/25 bg-emerald-500/[0.06] text-emerald-200',
    amber: 'border-amber-500/25 bg-amber-500/[0.06] text-amber-200',
  };
  return (
    <div className={cx('rounded-lg border px-4 py-3 text-13', tones[tone], className)}>
      {title && <div className="font-medium">{title}</div>}
      {children && <div className={cx(title && 'mt-0.5 opacity-80')}>{children}</div>}
    </div>
  );
}

/** Inline result line shown next to a Save button. */
export function InlineMessage({ message, tone = 'neutral' }) {
  if (!message) return null;
  const color = tone === 'red' ? 'text-red-400' : tone === 'green' ? 'text-emerald-400' : 'text-neutral-400';
  return <span className={cx('text-13 animate-fade-in', color)}>{message}</span>;
}

export function CopyButton({ value, className }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        });
      }}
      className={cx('inline-flex h-6 w-6 items-center justify-center rounded text-neutral-500 transition hover:bg-white/[0.06] hover:text-neutral-200', className)}
      aria-label="Copy"
    >
      {copied ? <Icon.Check size={13} className="text-emerald-400" /> : <Icon.Copy size={13} />}
    </button>
  );
}

/** Dropdown menu anchored to a trigger. */
export function Menu({ trigger, children, align = 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div ref={ref} className="relative" onClick={(e) => e.stopPropagation()}>
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && (
        <div
          className={cx(
            'absolute z-50 mt-1.5 min-w-[200px] animate-fade-in rounded-lg bg-bg-raised p-1 shadow-menu',
            align === 'right' ? 'right-0' : 'left-0',
          )}
          onClick={() => setOpen(false)}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ icon, children, tone, ...props }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-13 transition-colors disabled:opacity-50',
        tone === 'danger' ? 'text-red-400 hover:bg-red-500/10' : 'text-neutral-300 hover:bg-white/[0.06] hover:text-white',
      )}
    >
      {icon}
      {children}
    </button>
  );
}

export function MenuSeparator() {
  return <div className="my-1 h-px bg-line" />;
}

/* ------------------------------------------------------------------ */
/* Confirm dialog (replaces window.confirm)                            */
/* ------------------------------------------------------------------ */

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const [typed, setTyped] = useState('');

  const confirm = useCallback((opts) => new Promise((resolve) => {
    setTyped('');
    setState({ ...opts, resolve });
  }), []);

  const close = (result) => {
    state?.resolve(result);
    setState(null);
  };

  useEffect(() => {
    if (!state) return;
    const onKey = (e) => { if (e.key === 'Escape') close(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const needsTyping = state?.confirmText;
  const canConfirm = !needsTyping || typed === state.confirmText;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 p-4 backdrop-blur-[2px] sm:items-center" onMouseDown={() => close(false)}>
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md animate-fade-in overflow-hidden rounded-xl border border-line-strong bg-bg-raised shadow-2xl"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="p-6">
              <h2 className="text-lg font-semibold tracking-tight text-white">{state.title}</h2>
              {state.description && <p className="mt-2 text-sm leading-relaxed text-neutral-400">{state.description}</p>}
              {needsTyping && (
                <div className="mt-5">
                  <label className="label">
                    Type <span className="font-mono text-neutral-100">{state.confirmText}</span> to confirm
                  </label>
                  <input autoFocus className="input font-mono" value={typed} onChange={(e) => setTyped(e.target.value)} />
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-line bg-bg px-6 py-3">
              {!state.hideCancel && <Button variant="ghost" onClick={() => close(false)}>Cancel</Button>}
              <Button
                autoFocus={!needsTyping}
                variant={state.tone === 'danger' ? 'danger' : 'primary'}
                disabled={!canConfirm}
                onClick={() => close(true)}
              >
                {state.confirmLabel || 'Continue'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  return useContext(ConfirmContext);
}
