import React, { useEffect, useState, useSyncExternalStore } from "react";
import { Accessibility, KeyRound, LockKeyhole, LogOut, MoreHorizontal, WifiOff } from "lucide-react";
import { api, ApiError, currentUser, login, logout, onSession, setSession, User } from "./api";
import { PasswordForm } from "./team";
import { Button, Choice, Field, Modal, useAction, useKit } from "./ui";

export const useUser = () => useSyncExternalStore(onSession, currentUser);

const hash = () => location.hash.replace(/^#\/?/, "");
export const go = (path: string) => {
  location.hash = "/" + path;
};
export function useRoute() {
  const [r, set] = useState(hash());
  useEffect(() => {
    const f = () => set(hash());
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  return r.split("/");
}
export function useOnline() {
  return useSyncExternalStore(
    (f) => {
      addEventListener("online", f);
      addEventListener("offline", f);
      return () => {
        removeEventListener("online", f);
        removeEventListener("offline", f);
      };
    },
    () => navigator.onLine,
  );
}

export function LangButton() {
  const { prefs, setPrefs } = useKit();
  const next = prefs.lang === "en" ? "bn" : "en";
  return (
    <button lang={next} onClick={() => setPrefs({ lang: next })} className="min-h-[44px] rounded-lg px-3 font-semibold hover:bg-sunken">
      {next === "bn" ? "বাংলা" : "English"}
    </button>
  );
}
export function DisplayButton() {
  const { t, prefs, setPrefs } = useKit();
  const [open, setOpen] = useState(false);
  const flag = (key: "contrast" | "motion", label: string, on: boolean) => (
    <label className="flex min-h-[48px] items-center justify-between gap-4 border-t border-line">
      <span className="font-semibold">{label}</span>
      <input
        type="checkbox"
        className="h-6 w-6 accent-[rgb(var(--brand))]"
        checked={on}
        onChange={() => setPrefs(key === "contrast" ? { contrast: !prefs.contrast } : { motion: !prefs.motion })}
      />
    </label>
  );
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label={t("Display settings", "প্রদর্শন সেটিংস")}
        className="grid h-11 w-11 place-items-center rounded-lg hover:bg-sunken"
      >
        <Accessibility className="h-5 w-5" />
      </button>
      <Modal title={t("Display settings", "প্রদর্শন সেটিংস")} open={open} onClose={() => setOpen(false)}>
        <div className="space-y-4">
          <Choice
            label={t("Text size", "লেখার আকার")}
            value={prefs.scale}
            onChange={(scale) => setPrefs({ scale })}
            columns="grid-cols-3"
            options={[
              { value: 1, label: t("Normal", "সাধারণ") },
              { value: 1.15, label: t("Large", "বড়") },
              { value: 1.3, label: t("Largest", "সবচেয়ে বড়") },
            ]}
          />
          <div>
            {flag("contrast", t("High contrast", "উচ্চ কনট্রাস্ট"), prefs.contrast)}
            {flag("motion", t("Reduce motion", "নড়াচড়া কমান"), !prefs.motion)}
          </div>
        </div>
      </Modal>
    </>
  );
}
function MfaButton({ user }: { user: User }) {
  const { t } = useKit();
  const { busy, run } = useAction();
  const [setup, setSetup] = useState<{ secret: string; qr_svg: string } | null>(null);
  const [code, setCode] = useState("");
  if (user.totp_enabled) return null;
  return (
    <>
      <button
        onClick={() => run("m", async () => setSetup(await api("/auth/mfa/setup", "POST")))}
        className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left hover:bg-sunken"
      >
        <KeyRound className="h-5 w-5" />
        {t("Turn on two-step sign-in", "দুই ধাপের সাইন ইন চালু করুন")}
      </button>
      <Modal title={t("Two-step sign-in", "দুই ধাপের সাইন ইন")} open={!!setup} onClose={() => setSetup(null)}>
        {setup && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                "e",
                async () => {
                  const u = await api<User>("/auth/mfa/enable", "POST", { code });
                  const s = JSON.parse(localStorage.getItem("agriconnect.session")!);
                  setSession({ ...s, user: u });
                  setSetup(null);
                },
                t("Two-step sign-in is on", "দুই ধাপের সাইন ইন চালু হয়েছে"),
              );
            }}
          >
            <p>
              {t(
                "Scan this with an authenticator app, then type the 6-digit code.",
                "অথেনটিকেটর অ্যাপ দিয়ে স্ক্যান করুন, তারপর ৬ সংখ্যার কোড লিখুন।",
              )}
            </p>
            <div className="mx-auto w-52" dangerouslySetInnerHTML={{ __html: setup.qr_svg }} />
            <p className="break-all text-center font-mono text-sm">{setup.secret}</p>
            <Field label={t("6-digit code", "৬ সংখ্যার কোড")}>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </Field>
            <Button type="submit" busy={busy === "e"} disabled={code.length !== 6} className="w-full">
              {t("Turn on", "চালু করুন")}
            </Button>
          </form>
        )}
      </Modal>
    </>
  );
}

export interface NavItem {
  path: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
}
export function Shell({
  user,
  nav,
  logo,
  status,
  children,
}: {
  user: User;
  nav: NavItem[];
  logo: React.ReactNode;
  status?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { t } = useKit();
  const [route] = useRoute();
  const online = useOnline();
  const [more, setMore] = useState(false),
    [pass, setPass] = useState(false);
  const active = nav.some((x) => x.path === route) ? route : nav[0].path;
  const main = nav.length > 5 ? nav.slice(0, 4) : nav;
  const link = (x: NavItem, side: boolean) => (
    <a
      key={x.path}
      href={`#/${x.path}`}
      onClick={() => setMore(false)}
      aria-current={active === x.path ? "page" : undefined}
      className={
        side
          ? `flex min-h-[46px] items-center gap-3 rounded-lg px-3 font-semibold ${active === x.path ? "bg-brand text-on-brand" : "hover:bg-sunken"}`
          : `flex min-h-[60px] flex-1 flex-col items-center justify-center gap-0.5 px-1 text-center text-xs font-semibold leading-tight ${active === x.path ? "text-brand shadow-[inset_0_3px_0_rgb(var(--brand))]" : "text-muted"}`
      }
    >
      {x.icon}
      <span className={side ? "flex-1" : ""}>{x.label}</span>
      {!!x.badge && (
        <span className={`rounded-full bg-accent px-2 text-sm font-bold text-ink ${side ? "" : "absolute ml-8 -mt-6 text-xs"}`}>
          {x.badge}
        </span>
      )}
    </a>
  );
  const account = (
    <div className="space-y-1">
      <div className="px-3 py-1">
        <div className="font-semibold">{user.full_name}</div>
        <div className="text-sm text-muted">{user.scope || user.email}</div>
      </div>
      <button
        onClick={() => {
          setMore(false);
          setPass(true);
        }}
        className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left hover:bg-sunken"
      >
        <LockKeyhole className="h-5 w-5" />
        {t("Change password", "পাসওয়ার্ড বদলান")}
      </button>
      <MfaButton user={user} />
      <button onClick={logout} className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left hover:bg-sunken">
        <LogOut className="h-5 w-5" />
        {t("Sign out", "সাইন আউট")}
      </button>
    </div>
  );
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[260px_1fr]">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
        className="skip"
      >
        {t("Skip to content", "মূল অংশে যান")}
      </a>
      <aside className="no-print sticky top-0 hidden h-screen flex-col gap-4 overflow-auto border-r border-line bg-surface p-4 lg:flex">
        <div className="px-1 py-1">{logo}</div>
        <nav aria-label={t("Main", "প্রধান")} className="flex-1 space-y-1">
          {nav.map((x) => link(x, true))}
        </nav>
        {account}
      </aside>
      <div className="min-w-0">
        <header className="no-print sticky top-0 z-30 flex items-center gap-1 border-b border-line bg-surface px-3 py-1 lg:justify-end lg:px-8">
          <div className="flex-1 lg:hidden">{logo}</div>
          {status}
          <LangButton />
          <DisplayButton />
        </header>
        {!online && (
          <div role="status" className="flex items-center justify-center gap-2 bg-accent px-4 py-2 font-semibold text-ink">
            <WifiOff className="h-5 w-5" />
            {t("You are offline", "আপনি অফলাইনে আছেন")}
          </div>
        )}
        <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 pb-28 pt-6 outline-none lg:px-8 lg:pb-12">
          {children}
        </main>
      </div>
      <nav
        aria-label={t("Main", "প্রধান")}
        className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {main.map((x) => link(x, false))}
        <button
          onClick={() => setMore(true)}
          className="flex min-h-[60px] flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold text-muted"
        >
          <MoreHorizontal className="h-5 w-5" />
          {t("More", "আরও")}
        </button>
      </nav>
      <Modal title={t("Change password", "পাসওয়ার্ড বদলান")} open={pass} onClose={() => setPass(false)}>
        <PasswordForm onDone={() => setPass(false)} />
      </Modal>
      <Modal title={t("More", "আরও")} open={more} onClose={() => setMore(false)}>
        <nav className="space-y-1">{nav.slice(main.length).map((x) => link(x, true))}</nav>
        <div className="mt-3 border-t border-line pt-3">{account}</div>
      </Modal>
    </div>
  );
}

interface Demo {
  email: string;
  password: string;
  label_en: string;
  label_bn: string;
}
export function LoginForm({ stay }: { stay?: boolean }) {
  const { t } = useKit();
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [code, setCode] = useState("");
  const [mfa, setMfa] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState("");
  const [demos, setDemos] = useState<Demo[]>([]);
  useEffect(() => {
    api<Demo[]>("/auth/sandbox")
      .then(setDemos)
      .catch(() => {});
  }, []);
  const enter = async (e: string, p: string, key: string) => {
    setBusy(key);
    setError("");
    try {
      await login(e, p, code || undefined);
      if (!stay) go("");
    } catch (x) {
      if ((x as ApiError).code === "mfa_required") {
        setMfa(true);
        setEmail(e);
        setPassword(p);
      } else setError((x as Error).message);
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="space-y-6">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          enter(email, password, "form");
        }}
      >
        <Field label={t("Email", "ইমেইল")}>
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t("Password", "পাসওয়ার্ড")}>
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {mfa && (
          <Field label={t("6-digit code", "৬ সংখ্যার কোড")} hint={t("From your authenticator app", "আপনার অথেনটিকেটর অ্যাপ থেকে")}>
            <input
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
        )}
        {error && (
          <p role="alert" className="font-semibold text-danger">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" busy={busy === "form"} className="w-full">
          {t("Sign in", "সাইন ইন")}
        </Button>
      </form>
      {demos.length > 0 && (
        <div>
          <h2 className="mb-2 font-semibold">{t("Demo accounts", "ডেমো অ্যাকাউন্ট")}</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {demos.map((d) => (
              <Button key={d.email} variant="quiet" busy={busy === d.email} onClick={() => enter(d.email, d.password, d.email)}>
                {t(d.label_en, d.label_bn)}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
