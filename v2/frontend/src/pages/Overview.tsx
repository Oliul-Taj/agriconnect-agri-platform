import { useState } from "react";
import { Download, Sprout } from "lucide-react";
import { api, saveBlob } from "../kit/api";
import { Badge, Button, Choice, Facts, Loading, Note, Page, Section, Table, useAction, useKit, useLoad, when } from "../kit/ui";
import { useUser } from "../kit/shell";
import { useLabels } from "../lib/labels";

interface District {
  name: string;
  farmers: number;
  issued: number;
  redeemed: number;
  open_cases: number;
}
type Metric = "farmers" | "rate" | "open_cases";
const value = (d: District, m: Metric) =>
  m === "farmers" ? d.farmers : m === "open_cases" ? d.open_cases : d.issued ? Math.round((100 * d.redeemed) / d.issued) : 0;

function DistrictMap({ rows }: { rows: District[] }) {
  const { t, n } = useKit();
  const L = useLabels();
  const [metric, setMetric] = useState<Metric>("farmers");
  const [pick, setPick] = useState<string | null>(null);
  const shapes = useLoad<{ name: string; d: string; x: number; y: number }[]>(() => fetch("/data/districts.json").then((r) => r.json()));
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  const max = metric === "rate" ? 100 : Math.max(1, ...rows.map((r) => value(r, metric)));
  const label = {
    farmers: t("Registered farmers", "নিবন্ধিত কৃষক"),
    rate: t("Vouchers collected, %", "ভাউচার সংগ্রহ, %"),
    open_cases: t("Open crop cases", "খোলা ফসল সমস্যা"),
  };
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,320px)_1fr]">
      <svg
        viewBox="0 0 640 890"
        role="img"
        aria-label={t(
          "Map of Bangladesh by district. The table beside it has the same numbers.",
          "জেলা অনুযায়ী বাংলাদেশের মানচিত্র। পাশের টেবিলে একই সংখ্যা আছে।",
        )}
        className="mx-auto max-h-[480px] w-full"
      >
        {shapes.data?.map((s) => {
          const r = by[s.name],
            v = r ? value(r, metric) : null;
          return (
            <path
              key={s.name}
              d={s.d}
              onMouseEnter={() => r && setPick(s.name)}
              onMouseLeave={() => setPick(null)}
              fill={
                v === null
                  ? "rgb(var(--sunken))"
                  : metric === "open_cases"
                    ? `rgb(172 32 24 / ${0.12 + 0.78 * (v / max)})`
                    : `rgb(11 97 54 / ${0.15 + 0.8 * (v / max)})`
              }
              stroke={pick === s.name ? "rgb(var(--ink))" : "rgb(var(--surface))"}
              strokeWidth={pick === s.name ? 4 : 1.5}
            >
              <title>
                {s.name}
                {v === null ? "" : `: ${v}`}
              </title>
            </path>
          );
        })}
      </svg>
      <div className="space-y-4">
        <Choice
          hideLabel
          label={t("Show on map", "মানচিত্রে দেখান")}
          value={metric}
          onChange={setMetric}
          columns="grid-cols-1 sm:grid-cols-3"
          options={(Object.keys(label) as Metric[]).map((m) => ({ value: m, label: label[m] }))}
        />
        <table className="w-full">
          <caption className="sr-only">{label[metric]}</caption>
          <tbody>
            {[...rows]
              .sort((a, b) => value(b, metric) - value(a, metric))
              .map((r) => (
                <tr
                  key={r.name}
                  onMouseEnter={() => setPick(r.name)}
                  onMouseLeave={() => setPick(null)}
                  className={`border-b border-line ${pick === r.name ? "bg-tint" : ""}`}
                >
                  <th scope="row" className="py-2 pl-2 text-left font-semibold">
                    {L.district(r.name)}
                  </th>
                  <td className="w-2/5">
                    <div className="h-2 rounded-full bg-sunken">
                      <div
                        className={`h-2 rounded-full ${metric === "open_cases" ? "bg-danger" : "bg-brand"}`}
                        style={{ width: `${(100 * value(r, metric)) / max}%` }}
                      />
                    </div>
                  </td>
                  <td className="w-16 pr-2 text-right font-semibold">{n(value(r, metric))}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Overview() {
  const { t, n, prefs } = useKit();
  const L = useLabels();
  const user = useUser()!;
  const { busy, run } = useAction();
  const d = useLoad(() => api("/dashboard"));
  const x = d.data;
  return (
    <Page
      title={t("Overview", "সারসংক্ষেপ")}
      lead={user.scope ? user.scope : t("Where inputs went, and where crops need help.", "উপকরণ কোথায় গেছে, আর কোথায় ফসলের সাহায্য দরকার।")}
      actions={
        user.role !== "officer" && (
          <Button
            variant="quiet"
            icon={<Download className="h-5 w-5" />}
            busy={busy === "csv"}
            onClick={() => run("csv", () => saveBlob("/export/redemptions.csv", "redemptions.csv"))}
          >
            {t("Download report", "প্রতিবেদন নামান")}
          </Button>
        )
      }
    >
      <Loading of={d}>
        {x && (
          <>
            {x.outbreaks.map((o: any) => (
              <Note key={o.condition + o.upazila} tone="danger">
                <strong className="font-bold">{t(o.en, o.bn)}</strong> · {o.upazila}, {L.district(o.district)}.{" "}
                {t(
                  `${o.farms} farms in 14 days. Consider a warning SMS.`,
                  `১৪ দিনে ${n(o.farms)}টি খামার। সতর্কতা এসএমএস পাঠানোর কথা ভাবুন।`,
                )}
              </Note>
            ))}
            <Facts
              items={[
                {
                  label: t("Farmers", "কৃষক"),
                  value: n(x.farmers),
                  note: t(`${x.with_plot} with mapped plot`, `${n(x.with_plot)} জনের জমির মানচিত্র আছে`),
                },
                { label: t("Inputs delivered", "উপকরণ পৌঁছেছে"), value: `৳${n(x.value_delivered)}` },
                { label: t("Vouchers to collect", "নেওয়া বাকি ভাউচার"), value: n(x.open_vouchers) },
                { label: t("Waiting for approval", "অনুমোদন বাকি"), value: n(x.pending), tone: x.pending ? "warn" : undefined },
              ]}
            />
            <Section title={t("Programmes", "কর্মসূচি")}>
              <div className="space-y-6">
                {x.programmes.map((p: any) => (
                  <div key={p.id}>
                    <div className="mb-2 flex flex-wrap justify-between gap-x-4">
                      <span className="font-semibold">{t(p.name, p.name_bn)}</span>
                      <span className="text-muted">
                        {t("Ends", "শেষ")} {when(p.ends_on, prefs.lang, false)}
                      </span>
                    </div>
                    <div
                      role="img"
                      aria-label={t(
                        `${p.redeemed} collected, ${p.committed} promised, of ${p.total} ${p.unit}`,
                        `${p.total} ${p.unit}-এর মধ্যে ${p.committed} বরাদ্দ, ${p.redeemed} নেওয়া`,
                      )}
                      className="relative h-7 overflow-hidden rounded-md bg-sunken"
                    >
                      <div className="absolute inset-y-0 left-0 bg-accent" style={{ width: `${(100 * p.committed) / p.total}%` }} />
                      <div className="absolute inset-y-0 left-0 bg-brand" style={{ width: `${(100 * p.redeemed) / p.total}%` }} />
                    </div>
                    <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                      {[
                        [t("Collected", "নেওয়া হয়েছে"), p.redeemed, "bg-brand"],
                        [t("Promised, not collected", "বরাদ্দ, নেওয়া বাকি"), p.committed - p.redeemed, "bg-accent"],
                        [t("Unused", "অব্যবহৃত"), p.total - p.committed, "bg-sunken border border-muted"],
                      ].map(([l, v, c]) => (
                        <div key={l as string} className="flex items-center gap-2">
                          <span aria-hidden className={`h-3 w-3 rounded-sm ${c}`} />
                          <dt>{l}</dt>
                          <dd className="font-semibold">
                            {n(v as number)} {L.unit(p.unit)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
            </Section>
            <Section title={t("By district", "জেলা অনুযায়ী")}>
              <DistrictMap rows={x.districts} />
            </Section>
            {user.role !== "officer" && (
              <Section title={t("Harvest against target", "লক্ষ্যমাত্রা বনাম উৎপাদন")}>
                <Table
                  caption="Targets"
                  empty=""
                  rows={x.targets as any[]}
                  rowKey={(r) => r.id}
                  cols={[
                    {
                      head: t("Crop", "ফসল"),
                      cell: (r) => (
                        <>
                          <span className="font-semibold">{r.crop}</span> <span className="text-muted">{r.season}</span>
                        </>
                      ),
                    },
                    { head: t("District", "জেলা"), cell: (r) => L.district(r.district) },
                    { head: t("Target, t", "লক্ষ্য, টন"), right: true, cell: (r) => n(r.target) },
                    { head: t("Actual, t", "প্রকৃত, টন"), right: true, cell: (r) => n(r.actual) },
                    {
                      head: t("Gap", "পার্থক্য"),
                      right: true,
                      cell: (r) => {
                        const g = (100 * (r.actual - r.target)) / r.target;
                        return (
                          <Badge tone={g < 0 ? "danger" : "ok"}>
                            {g > 0 ? "+" : ""}
                            {n(g, 1)}%
                          </Badge>
                        );
                      },
                    },
                    { head: t("Margin per kg", "কেজিতে লাভ"), right: true, cell: (r) => `৳${n(r.price - r.cost, 1)}` },
                  ]}
                />
              </Section>
            )}
            {!x.farmers && (
              <Note>
                <Sprout className="mr-2 inline h-5 w-5" />
                {t("Register the first farmer to begin.", "শুরু করতে প্রথম কৃষক নিবন্ধন করুন।")}
              </Note>
            )}
          </>
        )}
      </Loading>
    </Page>
  );
}
