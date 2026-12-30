import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from "lucide-react";
import { apiBlob } from "./api";

/* ---------- Preferences: language, text size, contrast, motion ---------- */
export type Lang = "en" | "bn";
export interface Prefs {
  lang: Lang;
  scale: number;
  contrast: boolean;
  motion: boolean;
}
const PREF_KEY = "agriconnect.prefs";
const defaults: Prefs = { lang: "bn" as Lang, scale: 1, contrast: false, motion: true };

type Toast = { id: number; kind: "ok" | "error" | "info"; text: string };
interface Kit {
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  /** Picks the right language: t("Save", "সংরক্ষণ করুন") */
  t: (en: string, bn: string) => string;
  /** Localised number (Bangla digits when Bangla is on) */
  n: (v: number, digits?: number) => string;
  toast: (text: string, kind?: Toast["kind"]) => void;
}
const Ctx = createContext<Kit>(null!);
export const useKit = () => useContext(Ctx);

export function KitProvider({ children }: { children: React.ReactNode }) {
  const [prefs, set] = useState<Prefs>(() => {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(PREF_KEY) || "{}") };
    } catch {
      return defaults;
    }
  });
  const [toasts, setToasts] = useState<Toast[]>([]);
  useEffect(() => {
    const el = document.documentElement;
    el.lang = prefs.lang;
    el.style.setProperty("--text-scale", String(prefs.scale));
    el.dataset.contrast = prefs.contrast ? "high" : "normal";
    el.dataset.motion = prefs.motion ? "on" : "off";
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
    } catch {
      /* private mode */
    }
  }, [prefs]);
  // The popover top layer keeps messages visible above an open dialog.
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = layer.current;
    if (!el?.showPopover) return;
    if (el.matches(":popover-open")) el.hidePopover();
    if (toasts.length) el.showPopover();
  }, [toasts]);
  const toast = useCallback((text: string, kind: Toast["kind"] = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x.slice(-2), { id, kind, text }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), kind === "error" ? 9000 : 5000);
  }, []);
  const value = useMemo<Kit>(
    () => ({
      prefs,
      setPrefs: (p) => set((o) => ({ ...o, ...p })),
      toast,
      t: (en, bn) => (prefs.lang === "bn" ? bn : en),
      n: (v, digits = 0) => new Intl.NumberFormat(prefs.lang === "bn" ? "bn-BD" : "en-IN", { maximumFractionDigits: digits }).format(v),
    }),
    [prefs, toast],
  );
  return (
    <Ctx.Provider value={value}>
      {children}
      <div ref={layer} {...{ popover: "manual" }} aria-live="polite" className="toasts no-print">
        {toasts.map((x) => (
          <div
            key={x.id}
            role={x.kind === "error" ? "alert" : "status"}
            className="flex w-full max-w-md items-start gap-3 rounded-lg bg-ink px-4 py-3 text-surface shadow-lg"
          >
            {x.kind === "ok" ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            ) : x.kind === "error" ? (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            ) : (
              <Info className="mt-0.5 h-5 w-5 shrink-0" />
            )}
            <span className="flex-1">{x.text}</span>
            <button aria-label="Dismiss" onClick={() => setToasts((y) => y.filter((z) => z.id !== x.id))} className="-m-2 p-2">
              <X className="h-5 w-5" />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

/* ---------- Data loading ---------- */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++run.current;
    try {
      const d = await fn();
      if (mine === run.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (mine === run.current) setError((e as Error).message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    reload();
    return () => {
      run.current++;
    };
  }, [reload]);
  return { data, error, reload };
}
/** Runs an action once at a time; shows failures as a toast. */
export function useAction() {
  const { toast } = useKit();
  const [busy, setBusy] = useState<string | null>(null);
  const lock = useRef(false);
  const run = async (key: string, fn: () => Promise<unknown>, done?: string) => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(key);
    try {
      await fn();
      if (done) toast(done);
      return true;
    } catch (e) {
      toast((e as Error).message, "error");
      return false;
    } finally {
      lock.current = false;
      setBusy(null);
    }
  };
  return { busy, run };
}
export function Loading({ of, children }: { of: { data: unknown; error: string | null; reload: () => void }; children?: React.ReactNode }) {
  const { t } = useKit();
  if (of.error)
    return (
      <div role="alert" className="card flex flex-wrap items-center gap-3 p-5">
        <AlertTriangle className="h-5 w-5 text-danger" />
        <span className="flex-1">{of.error}</span>
        <Button variant="quiet" onClick={of.reload}>
          {t("Try again", "আবার চেষ্টা করুন")}
        </Button>
      </div>
    );
  if (!of.data)
    return (
      <div role="status" className="flex items-center gap-2 p-6 text-muted">
        <Loader2 className="h-5 w-5 animate-spin" />
        {t("Loading", "লোড হচ্ছে")}
      </div>
    );
  return <>{children}</>;
}

/* ---------- Controls ---------- */
type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "quiet" | "danger" | "plain";
  size?: "md" | "lg";
  busy?: boolean;
  icon?: React.ReactNode;
};
export function Button({
  variant = "primary",
  size = "md",
  busy,
  icon,
  className = "",
  children,
  disabled,
  type = "button",
  ...p
}: BtnProps) {
  const look = {
    primary: "bg-brand text-on-brand border border-brand hover:brightness-110",
    quiet: "bg-surface text-ink border border-muted/60 hover:border-ink",
    danger: "bg-surface text-danger border border-danger hover:bg-danger/10",
    plain: "text-brand underline underline-offset-4 hover:no-underline",
  }[variant];
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...p}
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition disabled:cursor-not-allowed disabled:opacity-55 ${size === "lg" ? "min-h-[56px] px-6 text-lg" : "min-h-[44px] px-4"} ${look} ${className}`}
    >
      {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}
interface FieldProps {
  label: string;
  hint?: string;
  error?: string | null;
  children: React.ReactElement;
  optional?: boolean;
  className?: string;
}
export function Field({ label, hint, error, children, optional, className = "" }: FieldProps) {
  const id = useId();
  const { t } = useKit();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block font-semibold">
        {label}
        {optional && <span className="font-normal text-muted"> ({t("optional", "ঐচ্ছিক")})</span>}
      </label>
      {React.cloneElement(children, {
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": [hint && `${id}h`, error && `${id}e`].filter(Boolean).join(" ") || undefined,
        className: `input ${children.props.className ?? ""}`,
      })}
      {hint && (
        <p id={`${id}h`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}e`} className="mt-1 text-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
/** Radio group drawn as buttons: real inputs, arrow keys work. */
export function Choice<T extends string | number>({
  label,
  value,
  onChange,
  options,
  hideLabel,
  columns = "grid-cols-2 sm:grid-cols-3",
}: {
  label: string;
  hideLabel?: boolean;
  value: T | null;
  onChange: (v: T) => void;
  columns?: string;
  options: { value: T; label: React.ReactNode; note?: React.ReactNode; disabled?: boolean }[];
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className={hideLabel ? "sr-only" : "mb-1 font-semibold"}>{label}</legend>
      <div className={`grid gap-2 ${columns}`}>
        {options.map((o) => (
          <label
            key={String(o.value)}
            className={`relative flex min-h-[48px] cursor-pointer flex-col justify-center rounded-lg border px-3 py-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand ${o.disabled ? "cursor-not-allowed opacity-50" : ""} ${value === o.value ? "border-brand bg-tint ring-1 ring-brand" : "border-muted/60 bg-surface hover:border-ink"}`}
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={value === o.value}
              disabled={o.disabled}
              onChange={() => onChange(o.value)}
            />
            <span className="font-semibold">{o.label}</span>
            {o.note && <span className="text-sm text-muted">{o.note}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
/** Native <dialog>: focus trap, Esc and background inertness come from the browser. */
export function Modal({
  title,
  open,
  onClose,
  children,
  wide,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const { t } = useKit();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className={`m-auto max-h-[92vh] w-[calc(100%-1.5rem)] overflow-auto rounded-card border border-line bg-surface p-0 ${wide ? "max-w-3xl" : "max-w-lg"}`}
    >
      {open && (
        <div className="p-5 sm:p-6">
          <div className="mb-4 flex items-start gap-4">
            <h2 id={id} className="flex-1 text-xl font-bold">
              {title}
            </h2>
            <button
              onClick={onClose}
              aria-label={t("Close", "বন্ধ করুন")}
              className="-m-2 grid h-11 w-11 place-items-center rounded-lg hover:bg-sunken"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
const tones = {
  ok: "text-ok border-ok/50 bg-ok/10",
  warn: "text-warn border-warn/50 bg-warn/10",
  danger: "text-danger border-danger/50 bg-danger/10",
  brand: "text-brand border-brand/40 bg-tint",
  plain: "text-ink border-line bg-sunken",
};
export type Tone = keyof typeof tones;
export const Badge = ({ tone = "plain", children }: { tone?: Tone; children: React.ReactNode }) => (
  <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-sm font-semibold ${tones[tone]}`}>
    {children}
  </span>
);
export const Note = ({ tone = "plain", children }: { tone?: Tone; children: React.ReactNode }) => (
  <div className={`rounded-lg border px-4 py-3 ${tones[tone]}`}>
    <div className="text-ink">{children}</div>
  </div>
);

export function Page({
  title,
  lead,
  actions,
  children,
}: {
  title: string;
  lead?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${title} · AgriConnect`;
    ref.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [title]);
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h1 ref={ref} tabIndex={-1} className="text-2xl font-bold outline-none sm:text-3xl">
            {title}
          </h1>
          {lead && <p className="mt-1 max-w-prose text-muted">{lead}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}
export const Section = ({
  title,
  actions,
  children,
  className = "",
}: {
  title: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) => (
  <section className={`card p-4 sm:p-5 ${className}`}>
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <h2 className="flex-1 text-lg font-bold">{title}</h2>
      {actions}
    </div>
    {children}
  </section>
);
export const Facts = ({
  items,
}: {
  items: { label: string; value: React.ReactNode; note?: React.ReactNode; tone?: "danger" | "ok" | "warn" }[];
}) => (
  <dl className="card grid grid-cols-2 overflow-hidden lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
    {items.map((x) => (
      <div key={x.label} className="-ml-px -mt-px border-l border-t border-line p-4">
        <dt className="text-sm text-muted">{x.label}</dt>
        <dd
          className={`font-display text-2xl font-bold ${x.tone ? { danger: "text-danger", ok: "text-ok", warn: "text-warn" }[x.tone] : ""}`}
        >
          {x.value}
        </dd>
        {x.note && <dd className="text-sm text-muted">{x.note}</dd>}
      </div>
    ))}
  </dl>
);
/** Real table on wide screens, labelled cards on phones. */
export function Table<T>({
  caption,
  rows,
  cols,
  rowKey,
  empty,
}: {
  caption: string;
  rows: T[];
  rowKey: (r: T) => string | number;
  empty: string;
  cols: { head: string; cell: (r: T) => React.ReactNode; right?: boolean }[];
}) {
  if (!rows.length) return <p className="rounded-lg bg-sunken p-5 text-muted">{empty}</p>;
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b-2 border-ink/70">
              {cols.map((c) => (
                <th key={c.head} scope="col" className={`px-3 py-2 text-sm font-semibold first:pl-0 ${c.right ? "text-right" : ""}`}>
                  {c.head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={rowKey(r)} className="border-b border-line align-top">
                {cols.map((c) => (
                  <td key={c.head} className={`px-3 py-3 first:pl-0 ${c.right ? "text-right" : ""}`}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line md:hidden">
        {rows.map((r) => (
          <li key={rowKey(r)} className="py-3">
            <dl className="space-y-1">
              {cols.map((c) => (
                <div key={c.head} className="flex justify-between gap-4">
                  <dt className="shrink-0 text-sm text-muted">{c.head}</dt>
                  <dd className="min-w-0 text-right">{c.cell(r)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
export function Meter({
  label,
  value,
  max = 100,
  text,
  tone = "brand",
}: {
  label: string;
  value: number;
  max?: number;
  text?: string;
  tone?: "brand" | "ok" | "warn" | "danger";
}) {
  const pct = Math.max(0, Math.min(100, (value / (max || 1)) * 100));
  return (
    <div>
      <div className="mb-1 flex justify-between gap-3 text-sm">
        <span>{label}</span>
        <span className="font-semibold">{text ?? `${Math.round(pct)}%`}</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2.5 overflow-hidden rounded-full bg-sunken"
      >
        <div
          className={`h-full rounded-full ${{ brand: "bg-brand", ok: "bg-ok", warn: "bg-warn", danger: "bg-danger" }[tone]}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
/** Loads protected images with the session token. */
export function SecureImg({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const [src, setSrc] = useState<string>();
  const [bad, setBad] = useState(false);
  useEffect(() => {
    let url = "",
      live = true;
    setBad(false);
    apiBlob(path)
      .then((b) => {
        if (live) setSrc((url = URL.createObjectURL(b)));
      })
      .catch(() => live && setBad(true));
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  if (bad)
    return (
      <div role="img" aria-label={alt} className={`grid place-items-center bg-sunken text-sm text-muted ${className}`}>
        {alt}
      </div>
    );
  return src ? <img src={src} alt={alt} className={className} /> : <div className={`animate-pulse bg-sunken ${className}`} />;
}
export function speak(text: string, lang: Lang) {
  if (!("speechSynthesis" in window)) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang === "bn" ? "bn-BD" : "en-GB";
  u.rate = 0.9;
  speechSynthesis.speak(u);
  return true;
}
export const when = (iso: string, lang: Lang, time = true) =>
  new Date(iso).toLocaleString(lang === "bn" ? "bn-BD" : "en-GB", {
    timeZone: "Asia/Dhaka",
    day: "numeric",
    month: "short",
    ...(time ? { hour: "numeric", minute: "2-digit" } : { year: "numeric" }),
  });
