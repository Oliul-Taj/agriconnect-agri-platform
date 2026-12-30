import React, { useEffect, useState } from "react";
import { MapPin, Plus, Search, Trash2 } from "lucide-react";
import { api, ApiError } from "../kit/api";
import { Badge, Button, Choice, Field, Loading, Note, Page, Section, Table, useAction, useKit, useLoad, when } from "../kit/ui";
import { go, useUser } from "../kit/shell";
import { cached, enqueue } from "../lib/offline";
import { caseStatus, CROPS, useLabels, voucherStatus } from "../lib/labels";

export function Farmers() {
  const { t, n } = useKit();
  const L = useLabels();
  const user = useUser()!;
  const [q, setQ] = useState(""),
    [crop, setCrop] = useState(""),
    [term, setTerm] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setTerm(q), 300);
    return () => clearTimeout(id);
  }, [q]);
  const d = useLoad<any>(() => cached(`/farmers?limit=100&q=${encodeURIComponent(term)}&crop=${crop}`), [term, crop]);
  return (
    <Page
      title={t("Farmers", "কৃষক")}
      actions={
        user.role !== "agronomist" && (
          <Button icon={<Plus className="h-5 w-5" />} onClick={() => go("farmers/new")}>
            {t("Register farmer", "কৃষক নিবন্ধন")}
          </Button>
        )
      }
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
        <div className="relative">
          <Search aria-hidden className="absolute left-3 top-3 h-5 w-5 text-muted" />
          <input
            type="search"
            aria-label={t("Search farmers", "কৃষক খুঁজুন")}
            placeholder={t("Name, code, village, or full NID or phone", "নাম, কোড, গ্রাম, অথবা পুরো এনআইডি বা ফোন")}
            className="input pl-10"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <select aria-label={t("Crop", "ফসল")} className="input" value={crop} onChange={(e) => setCrop(e.target.value)}>
          <option value="">{t("All crops", "সব ফসল")}</option>
          {Object.keys(CROPS).map((c) => (
            <option key={c} value={c}>
              {L.crop(c)}
            </option>
          ))}
        </select>
      </div>
      <Loading of={d}>
        {d.data && (
          <div className="card p-4 sm:p-5">
            <p className="mb-2 text-muted">{t(`${d.data.total} farmers`, `${n(d.data.total)} জন কৃষক`)}</p>
            <Table
              caption={t("Farmers", "কৃষক")}
              rows={d.data.items as any[]}
              rowKey={(f) => f.id}
              empty={t("No farmer matches. Check the spelling or register a new one.", "কোনো কৃষক মেলেনি। বানান দেখুন বা নতুন নিবন্ধন করুন।")}
              cols={[
                {
                  head: t("Name", "নাম"),
                  cell: (f) => (
                    <a href={`#/farmers/${f.id}`} className="inline-block py-1 font-semibold text-brand underline underline-offset-4">
                      {f.name}
                    </a>
                  ),
                },
                { head: t("Code", "কোড"), cell: (f) => <span className="font-mono text-sm">{f.code}</span> },
                { head: t("Area", "এলাকা"), cell: (f) => `${f.village}, ${f.upazila}` },
                { head: t("Crop", "ফসল"), cell: (f) => L.crop(f.crop) },
                { head: t("Land, decimal", "জমি, শতক"), right: true, cell: (f) => n(f.land_decimal, 1) },
              ]}
            />
          </div>
        )}
      </Loading>
    </Page>
  );
}

export function PlotShape({ ring, className = "h-40" }: { ring: number[][]; className?: string }) {
  if (ring.length < 2) return null;
  const k = Math.cos((ring[0][1] * Math.PI) / 180),
    xs = ring.map((p) => p[0] * k),
    ys = ring.map((p) => -p[1]);
  const x0 = Math.min(...xs),
    y0 = Math.min(...ys),
    s = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) || 1e-6;
  const pts = xs.map((x, i) => [((x - x0) / s) * 100, ((ys[i] - y0) / s) * 100]);
  return (
    <svg viewBox="-8 -8 116 116" role="img" aria-label="Plot outline" className={`w-full ${className}`}>
      <polygon points={pts.map((p) => p.join(",")).join(" ")} fill="rgb(var(--tint))" stroke="rgb(var(--brand))" strokeWidth="2" />
      {pts.map((p, i) => (
        <g key={i}>
          <circle cx={p[0]} cy={p[1]} r="5" fill="rgb(var(--brand))" />
          <text x={p[0]} y={p[1] + 2.4} textAnchor="middle" fontSize="6.5" fill="#fff">
            {i + 1}
          </text>
        </g>
      ))}
    </svg>
  );
}
export function decimals(ring: number[][]) {
  if (ring.length < 3) return 0;
  const R = 6371008.8,
    r = Math.PI / 180,
    k = Math.cos((ring.reduce((a, p) => a + p[1], 0) / ring.length) * r);
  const p = ring.map(([x, y]) => [(x - ring[0][0]) * r * R * k, (y - ring[0][1]) * r * R]);
  return (
    Math.abs(
      p.reduce((a, c, i) => {
        const m = p[(i + 1) % p.length];
        return a + c[0] * m[1] - m[0] * c[1];
      }, 0),
    ) /
    2 /
    40.468564224
  );
}

const latin = (s: string) => s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
export function RegisterFarmer() {
  const { t, n, toast } = useKit();
  const L = useLabels();
  const user = useUser()!;
  const { busy, run } = useAction();
  const [f, setF] = useState({
    name: "",
    nid: "",
    phone: "",
    district: "",
    upazila: user.scope ?? "",
    village: "",
    crop: "rice",
    land: "",
  });
  const [plot, setPlot] = useState<number[][]>([]),
    [acc, setAcc] = useState<number | null>(null);
  const [consent, setConsent] = useState(false),
    [tried, setTried] = useState(false);
  // An officer works in one upazila, so its district is already known from earlier farmers.
  useEffect(() => {
    if (user.scope)
      cached<any>("/farmers?limit=100&q=&crop=")
        .then((r) => r.items[0] && setF((x) => ({ ...x, district: x.district || r.items[0].district })))
        .catch(() => {});
  }, [user.scope]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<any>) => setF({ ...f, [k]: e.target.value });
  const nid = latin(f.nid).replace(/\D/g, ""),
    phone = latin(f.phone).replace(/\D/g, "").replace(/^88/, "");
  const bad = {
    name: f.name.trim().length < 2 && t("Write the farmer's name", "কৃষকের নাম লিখুন"),
    nid:
      ![10, 13, 17].includes(nid.length) &&
      t(`NID has 10, 13 or 17 digits. You typed ${nid.length}.`, `এনআইডি ১০, ১৩ বা ১৭ সংখ্যার হয়। আপনি ${n(nid.length)}টি লিখেছেন।`),
    phone: !/^01[3-9]\d{8}$/.test(phone) && t("Write 11 digits, starting with 01", "০১ দিয়ে শুরু ১১ সংখ্যা লিখুন"),
    district: !f.district && t("Write the district", "জেলা লিখুন"),
    upazila: !f.upazila && t("Write the upazila", "উপজেলা লিখুন"),
    consent: !consent && t("Ask the farmer first, then tick this box", "আগে কৃষকের অনুমতি নিন, তারপর টিক দিন"),
  };
  const err = (k: keyof typeof bad) => (tried && bad[k]) || null;
  const mark = () =>
    run(
      "gps",
      () =>
        new Promise<void>((ok, no) =>
          navigator.geolocation
            ? navigator.geolocation.getCurrentPosition(
                (p) => {
                  setPlot((x) => [...x, [p.coords.longitude, p.coords.latitude]]);
                  setAcc(p.coords.accuracy);
                  ok();
                },
                () =>
                  no(
                    new Error(t("Could not get location. Turn on GPS and allow access.", "অবস্থান পাওয়া যায়নি। জিপিএস চালু করে অনুমতি দিন।")),
                  ),
                { enableHighAccuracy: true, timeout: 20000 },
              )
            : no(new Error(t("This device has no GPS.", "এই ফোনে জিপিএস নেই।"))),
        ),
    );
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (Object.values(bad).some(Boolean)) {
      setTimeout(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    const data = {
      name: f.name.trim(),
      nid,
      phone,
      district: f.district,
      upazila: f.upazila,
      village: f.village,
      crop: f.crop,
      land_decimal: Number(latin(f.land)) || 0,
      plot: plot.length >= 3 ? plot : null,
      consent,
    };
    await run("save", async () => {
      try {
        const r = await api("/farmers", "POST", data);
        toast(t(`Registered. Code ${r.code}`, `নিবন্ধন হয়েছে। কোড ${r.code}`));
        go(`farmers/${r.id}`);
      } catch (x) {
        if ((x as ApiError).status !== 0) throw x;
        await enqueue({ type: "farmer.create", data, label: data.name });
        toast(t("Saved on this phone. It will be sent when there is signal.", "ফোনে রাখা হয়েছে। নেটওয়ার্ক পেলে পাঠানো হবে।"), "info");
        go("sync");
      }
    });
  };
  return (
    <Page title={t("Register farmer", "কৃষক নিবন্ধন")} lead={t("Works without signal.", "নেটওয়ার্ক ছাড়াও কাজ করে।")}>
      <form noValidate onSubmit={submit} className="space-y-5">
        <Section title={t("Person", "ব্যক্তি")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Full name", "পুরো নাম")} error={err("name")}>
              <input autoComplete="off" value={f.name} onChange={set("name")} />
            </Field>
            <Field label={t("Mobile number", "মোবাইল নম্বর")} error={err("phone")}>
              <input type="tel" inputMode="tel" autoComplete="off" value={f.phone} onChange={set("phone")} />
            </Field>
            <Field
              label={t("National ID number", "জাতীয় পরিচয়পত্র নম্বর")}
              error={err("nid")}
              hint={t("Stored encrypted", "সুরক্ষিতভাবে রাখা হয়")}
              className="sm:col-span-2"
            >
              <input inputMode="numeric" autoComplete="off" value={f.nid} onChange={set("nid")} />
            </Field>
          </div>
        </Section>
        <Section title={t("Place and crop", "এলাকা ও ফসল")}>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={t("District", "জেলা")} error={err("district")}>
                <input value={f.district} onChange={set("district")} />
              </Field>
              <Field label={t("Upazila", "উপজেলা")} error={err("upazila")}>
                <input value={f.upazila} disabled={!!user.scope} onChange={set("upazila")} />
              </Field>
              <Field label={t("Village", "গ্রাম")} optional>
                <input value={f.village} onChange={set("village")} />
              </Field>
            </div>
            <Choice
              label={t("Main crop", "প্রধান ফসল")}
              value={f.crop}
              onChange={(crop) => setF({ ...f, crop })}
              columns="grid-cols-3 sm:grid-cols-6"
              options={Object.keys(CROPS).map((c) => ({ value: c, label: L.crop(c) }))}
            />
            <Field label={t("Land, in decimals (shotok)", "জমি, শতক")} optional className="max-w-xs">
              <input inputMode="decimal" value={f.land} onChange={set("land")} />
            </Field>
          </div>
        </Section>
        <Section title={t("Plot corners", "জমির কোনা")}>
          <p className="mb-3 text-muted">
            {t(
              "Walk to each corner in order and mark it. Three or more corners give the measured area.",
              "একে একে প্রতিটি কোনায় গিয়ে চিহ্ন দিন। তিন বা বেশি কোনা দিলে মাপ পাওয়া যাবে।",
            )}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-3">
              <Button
                variant="quiet"
                size="lg"
                className="w-full"
                busy={busy === "gps"}
                onClick={mark}
                icon={<MapPin className="h-5 w-5" />}
              >
                {t(`Mark corner ${plot.length + 1}`, `${n(plot.length + 1)} নম্বর কোনা চিহ্নিত করুন`)}
              </Button>
              {acc !== null && (
                <p role="status" className={acc > 15 ? "font-semibold text-warn" : "text-muted"}>
                  {t(`GPS accuracy ${Math.round(acc)} m`, `জিপিএস নির্ভুলতা ${n(acc)} মি.`)}
                  {acc > 15 && t(". Wait in the open for a better fix.", "। খোলা জায়গায় একটু অপেক্ষা করুন।")}
                </p>
              )}
              {plot.length > 0 && (
                <Button variant="plain" icon={<Trash2 className="h-4 w-4" />} onClick={() => setPlot(plot.slice(0, -1))}>
                  {t("Remove last corner", "শেষ কোনা মুছুন")}
                </Button>
              )}
            </div>
            {plot.length >= 3 && (
              <div>
                <PlotShape ring={plot} />
                <p className="text-center font-semibold">
                  {n(decimals(plot), 1)} {t("decimals", "শতক")}
                </p>
              </div>
            )}
          </div>
        </Section>
        <div>
          <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border border-muted/60 bg-surface p-4">
            <input
              type="checkbox"
              aria-invalid={!!err("consent")}
              className="mt-0.5 h-6 w-6 shrink-0 accent-[rgb(var(--brand))]"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>
              {t(
                "The farmer agrees that this programme may store these details and contact them by SMS.",
                "কৃষক সম্মতি দিয়েছেন যে এই কর্মসূচি তাঁর তথ্য রাখতে ও এসএমএস পাঠাতে পারবে।",
              )}
            </span>
          </label>
          {err("consent") && <p className="mt-1 text-sm font-semibold text-danger">{err("consent")}</p>}
        </div>
        <Button type="submit" size="lg" busy={busy === "save"} className="w-full sm:w-auto">
          {t("Register farmer", "কৃষক নিবন্ধন করুন")}
        </Button>
      </form>
    </Page>
  );
}

export function FarmerDetail({ id }: { id: string }) {
  const { t, n, prefs } = useKit();
  const L = useLabels();
  const user = useUser()!;
  const { busy, run } = useAction();
  const d = useLoad<any>(() => cached(`/farmers/${id}`), [id]);
  const progs = useLoad<any[]>(() => (user.role === "agronomist" ? Promise.resolve([]) : cached("/programmes")));
  const cat = useLoad<any>(() => cached("/cases/catalogue"));
  const [prog, setProg] = useState<string | null>(null),
    [qty, setQty] = useState("");
  const f = d.data,
    p = progs.data?.find((x) => x.id === prog);
  return (
    <Page
      title={f?.name ?? t("Farmer", "কৃষক")}
      lead={f && <span className="font-mono">{f.code}</span>}
      actions={
        f &&
        user.role !== "agronomist" && (
          <Button variant="quiet" onClick={() => go(`cases/new/${id}`)}>
            {t("Check a crop problem", "ফসলের সমস্যা দেখুন")}
          </Button>
        )
      }
    >
      <Loading of={d}>
        {f && (
          <>
            <div className="grid gap-5 lg:grid-cols-2">
              <Section title={t("Details", "বিবরণ")}>
                <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
                  {[
                    [
                      t("Phone", "ফোন"),
                      <a className="font-semibold text-brand underline" href={`tel:${f.phone}`}>
                        {f.phone}
                      </a>,
                    ],
                    [t("NID", "এনআইডি"), f.nid],
                    [t("Address", "ঠিকানা"), `${f.village}, ${f.upazila}, ${L.district(f.district)}`],
                    [t("Crop", "ফসল"), L.crop(f.crop)],
                    [t("Land declared", "ঘোষিত জমি"), `${n(f.land_decimal, 1)} ${t("decimals", "শতক")}`],
                    [
                      t("Land measured", "মাপা জমি"),
                      f.plot_decimal ? `${n(f.plot_decimal, 1)} ${t("decimals", "শতক")}` : t("Not mapped", "মাপা হয়নি"),
                    ],
                  ].map(([k, v]) => (
                    <React.Fragment key={k as string}>
                      <dt className="text-muted">{k}</dt>
                      <dd>{v}</dd>
                    </React.Fragment>
                  ))}
                </dl>
                {f.plot && <PlotShape ring={f.plot} className="mt-4 h-36" />}
              </Section>
              {user.role !== "agronomist" && (
                <Section title={t("Request inputs", "উপকরণের আবেদন")}>
                  <Loading of={progs}>
                    <form
                      className="space-y-4"
                      onSubmit={(e) => {
                        e.preventDefault();
                        run(
                          "req",
                          async () => {
                            await api("/vouchers", "POST", { farmer_id: id, programme_id: prog, qty: Number(latin(qty)) });
                            setQty("");
                            setProg(null);
                            d.reload();
                          },
                          t("Sent for approval", "অনুমোদনের জন্য পাঠানো হয়েছে"),
                        );
                      }}
                    >
                      <Choice
                        label={t("Programme", "কর্মসূচি")}
                        value={prog}
                        onChange={(v) => {
                          setProg(v);
                          setQty(String(progs.data!.find((x) => x.id === v)!.max_per_farmer));
                        }}
                        columns="grid-cols-1"
                        options={(progs.data ?? []).map((x) => ({
                          value: x.id,
                          label: t(x.name, x.name_bn),
                          note: t(`Up to ${x.max_per_farmer} ${x.unit} each`, `জনপ্রতি সর্বোচ্চ ${n(x.max_per_farmer)} ${L.unit(x.unit)}`),
                        }))}
                      />
                      {p && (
                        <Field label={`${t("Quantity", "পরিমাণ")} (${L.unit(p.unit)})`}>
                          <input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
                        </Field>
                      )}
                      <Button type="submit" disabled={!prog || !(Number(latin(qty)) > 0)} busy={busy === "req"}>
                        {t("Send for approval", "অনুমোদনের জন্য পাঠান")}
                      </Button>
                    </form>
                  </Loading>
                </Section>
              )}
            </div>
            <Section title={t("Vouchers", "ভাউচার")}>
              <Table
                caption={t("Vouchers", "ভাউচার")}
                rows={f.vouchers as any[]}
                rowKey={(v) => v.id}
                empty={t("No vouchers yet.", "এখনো কোনো ভাউচার নেই।")}
                cols={[
                  { head: t("Item", "উপকরণ"), cell: (v) => L.item(v.item) },
                  { head: t("Collected", "নেওয়া"), cell: (v) => `${n(v.redeemed_qty)} / ${n(v.qty)} ${L.unit(v.unit)}` },
                  {
                    head: t("Status", "অবস্থা"),
                    cell: (v) => {
                      const [e, b, tone] = voucherStatus[v.status];
                      return <Badge tone={tone}>{t(e, b)}</Badge>;
                    },
                  },
                  { head: t("Date", "তারিখ"), cell: (v) => when(v.created_at, prefs.lang, false) },
                ]}
              />
            </Section>
            <Section title={t("Crop problems", "ফসলের সমস্যা")}>
              <Table
                caption={t("Cases", "সমস্যা")}
                rows={f.cases as any[]}
                rowKey={(c) => c.id}
                empty={t("None reported.", "কোনো সমস্যা জানানো হয়নি।")}
                cols={[
                  {
                    head: t("Likely", "সম্ভাব্য"),
                    cell: (c) => {
                      const k = cat.data?.conditions.find((x: any) => x.id === c.condition);
                      return k ? t(k.en, k.bn) : "–";
                    },
                  },
                  {
                    head: t("Status", "অবস্থা"),
                    cell: (c) => {
                      const [e, b, tone] = caseStatus[c.status];
                      return <Badge tone={tone}>{t(e, b)}</Badge>;
                    },
                  },
                  { head: t("Date", "তারিখ"), cell: (c) => when(c.created_at, prefs.lang, false) },
                ]}
              />
            </Section>
          </>
        )}
      </Loading>
      {d.error && (
        <Note>{t("Open a farmer once with signal to see them offline later.", "নেটওয়ার্ক থাকতে একবার খুললে পরে অফলাইনেও দেখা যাবে।")}</Note>
      )}
    </Page>
  );
}
