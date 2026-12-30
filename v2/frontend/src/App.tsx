import { useEffect } from "react";
import { ClipboardList, CloudUpload, LayoutDashboard, Leaf, MessageSquare, ShieldCheck, Store, Ticket, UserCog, Users } from "lucide-react";
import { DisplayButton, LangButton, LoginForm, NavItem, Shell, useOnline, useRoute, useUser } from "./kit/shell";
import { Team } from "./kit/team";
import { useKit } from "./kit/ui";
import { clearCache, syncNow, useQueue } from "./lib/offline";
import { Overview } from "./pages/Overview";
import { FarmerDetail, Farmers, RegisterFarmer } from "./pages/Farmers";
import { Counter, Vouchers } from "./pages/Vouchers";
import { Cases, NewCase } from "./pages/Cases";
import { Broadcasts, SyncPage, Trust } from "./pages/More";

const Logo = () => (
  <span className="flex items-center gap-2 font-display text-xl font-extrabold">
    <img src="/icon.svg" alt="" className="h-9 w-9" />
    AgriConnect
  </span>
);

function Welcome() {
  const { t } = useKit();
  useEffect(() => {
    clearCache();
    document.title = "AgriConnect";
  }, []);
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-brand p-12 text-on-brand lg:flex">
        <div className="font-display text-2xl font-extrabold">AgriConnect</div>
        <div className="relative z-10 max-w-lg pb-56">
          <h1 className="text-5xl font-extrabold leading-[1.15]">
            {t("Every bag reaches the farmer it was meant for.", "প্রতিটি বস্তা পৌঁছাক যাঁর জন্য বরাদ্দ, তাঁর হাতে।")}
          </h1>
          <p className="mt-5 text-lg opacity-90">
            {t(
              "Farmer registry, input vouchers and crop help for field teams, dealers and donors.",
              "মাঠকর্মী, ডিলার ও দাতাদের জন্য কৃষক তালিকা, উপকরণ ভাউচার ও ফসলের সহায়তা।",
            )}
          </p>
        </div>
        <svg aria-hidden viewBox="0 0 800 300" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-64 w-full">
          {[...Array(9)].map((_, i) => (
            <path
              key={i}
              d={`M${-200 + i * 40} 300 Q ${250 + i * 25} ${120 - i * 4} ${400 + (i - 4) * 14} 40 L ${400 + (i - 3.5) * 14} 40 Q ${300 + i * 45} ${130} ${-60 + i * 150} 300Z`}
              fill={i % 2 ? "#0e7a45" : "#f5b014"}
              opacity={i % 2 ? 0.9 : 0.75}
            />
          ))}
        </svg>
      </section>
      <section className="flex flex-col p-5 sm:p-10">
        <div className="flex items-center justify-between">
          <div className="lg:invisible">
            <Logo />
          </div>
          <div className="flex">
            <LangButton />
            <DisplayButton />
          </div>
        </div>
        <div className="m-auto w-full max-w-md py-8">
          <h2 className="mb-6 text-3xl font-bold">{t("Sign in", "সাইন ইন")}</h2>
          <LoginForm />
        </div>
      </section>
    </main>
  );
}

export default function App() {
  const user = useUser();
  const { t, toast } = useKit();
  const [a, b, c] = useRoute();
  const online = useOnline(),
    queue = useQueue();
  useEffect(() => {
    if (!user || !online) return;
    const f = () =>
      syncNow()
        .then((r) => {
          if (r?.applied) toast(t(`${r.applied} saved records sent`, `রাখা ${r.applied}টি তথ্য পাঠানো হয়েছে`));
        })
        .catch(() => {});
    f();
    const id = setInterval(f, 60_000);
    return () => clearInterval(id); /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [user?.id, online]);
  if (!user) return <Welcome />;
  const I = "h-5 w-5";
  const all: Record<string, NavItem> = {
    overview: { path: "overview", label: t("Overview", "সারসংক্ষেপ"), icon: <LayoutDashboard className={I} /> },
    farmers: { path: "farmers", label: t("Farmers", "কৃষক"), icon: <Users className={I} /> },
    vouchers: { path: "vouchers", label: t("Vouchers", "ভাউচার"), icon: <Ticket className={I} /> },
    cases: { path: "cases", label: t("Crop problems", "ফসলের সমস্যা"), icon: <Leaf className={I} /> },
    alerts: { path: "alerts", label: t("SMS alerts", "এসএমএস"), icon: <MessageSquare className={I} /> },
    audit: { path: "audit", label: t("Audit", "নিরীক্ষা"), icon: <ShieldCheck className={I} /> },
    sync: { path: "sync", label: t("Waiting to send", "পাঠানো বাকি"), icon: <CloudUpload className={I} />, badge: queue.length },
    team: { path: "team", label: t("Team", "কর্মী"), icon: <UserCog className={I} /> },
    counter: { path: "counter", label: t("Counter", "কাউন্টার"), icon: <Store className={I} /> },
  };
  const nav = (
    {
      hq: ["overview", "vouchers", "farmers", "audit", "cases", "alerts", "team"],
      officer: ["farmers", "cases", "vouchers", "sync", "overview", "alerts"],
      dealer: ["counter"],
      agronomist: ["cases", "farmers"],
      donor: ["overview", "audit", "vouchers"],
    } as Record<string, string[]>
  )[user.role].map((k) => all[k]);
  const page = nav.some((x) => x.path === a) ? a : nav[0].path;
  return (
    <Shell
      user={user}
      nav={nav}
      logo={<Logo />}
      status={
        queue.length > 0 && user.role === "officer" ? (
          <a href="#/sync" className="flex min-h-[44px] items-center gap-1 rounded-lg px-2 font-semibold text-warn">
            <ClipboardList className="h-5 w-5" />
            {queue.length}
          </a>
        ) : undefined
      }
    >
      {page === "overview" ? (
        <Overview />
      ) : page === "farmers" ? (
        b === "new" ? (
          <RegisterFarmer />
        ) : b ? (
          <FarmerDetail id={b} />
        ) : (
          <Farmers />
        )
      ) : page === "vouchers" ? (
        <Vouchers />
      ) : page === "cases" ? (
        b === "new" && c ? (
          <NewCase farmerId={c} />
        ) : (
          <Cases />
        )
      ) : page === "alerts" ? (
        <Broadcasts />
      ) : page === "audit" ? (
        <Trust />
      ) : page === "team" ? (
        <Team />
      ) : page === "sync" ? (
        <SyncPage />
      ) : (
        <Counter />
      )}
    </Shell>
  );
}
