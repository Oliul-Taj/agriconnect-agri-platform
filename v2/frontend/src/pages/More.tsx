import { useState } from "react";
import { CheckCircle2, CloudUpload, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { api } from "../kit/api";
import { Badge, Button, Choice, Field, Loading, Note, Page, Section, Table, useAction, useKit, useLoad, when } from "../kit/ui";
import { useOnline, useUser } from "../kit/shell";
import { discard, syncNow, useQueue } from "../lib/offline";
import { CROPS, useLabels } from "../lib/labels";

export function SyncPage() {
  const { t, n, prefs } = useKit();
  const { busy, run } = useAction();
  const ops = useQueue(),
    online = useOnline();
  return (
    <Page
      title={t("Waiting to send", "পাঠানো বাকি")}
      lead={t(
        "Work saved on this phone. Do not clear browser data before it is sent.",
        "এই ফোনে রাখা কাজ। পাঠানোর আগে ব্রাউজারের তথ্য মুছবেন না।",
      )}
      actions={
        ops.length > 0 && (
          <Button
            disabled={!online}
            busy={busy === "s"}
            icon={<CloudUpload className="h-5 w-5" />}
            onClick={() =>
              run(
                "s",
                async () => {
                  const r = await syncNow();
                  if (r?.problems) throw new Error(t(`${r.problems} need fixing`, `${n(r.problems)}টি ঠিক করতে হবে`));
                },
                t("All sent", "সব পাঠানো হয়েছে"),
              )
            }
          >
            {t("Send now", "এখনই পাঠান")}
          </Button>
        )
      }
    >
      {!ops.length ? (
        <div className="card flex items-center gap-3 p-6">
          <CheckCircle2 className="h-7 w-7 text-ok" />
          {t("Everything has been sent.", "সব পাঠানো হয়েছে।")}
        </div>
      ) : (
        <ul className="space-y-3">
          {ops.map((o) => (
            <li key={o.id} className="card flex flex-wrap items-center gap-3 p-4">
              <div className="flex-1">
                <div className="font-semibold">{o.label}</div>
                <div className="text-sm text-muted">{when(new Date(o.at).toISOString(), prefs.lang)}</div>
                {o.problem && <p className="font-semibold text-danger">{o.problem}</p>}
              </div>
              {o.problem ? (
                <Button
                  variant="danger"
                  icon={<Trash2 className="h-5 w-5" />}
                  onClick={() =>
                    confirm(
                      t(
                        "Delete this unsent record from the phone? This cannot be undone.",
                        "না পাঠানো এই তথ্য ফোন থেকে মুছবেন? আর ফেরানো যাবে না।",
                      ),
                    ) && discard(o.id)
                  }
                >
                  {t("Delete", "মুছুন")}
                </Button>
              ) : (
                <Badge tone="warn">{t("Waiting", "অপেক্ষায়")}</Badge>
              )}
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

export function Broadcasts() {
  const { t, n, prefs } = useKit();
  const L = useLabels();
  const user = useUser()!;
  const { busy, run } = useAction();
  const d = useLoad<any>(() => api("/broadcasts"));
  const [kind, setKind] = useState("weather"),
    [crop, setCrop] = useState(""),
    [upazila, setUp] = useState(""),
    [body, setBody] = useState(""),
    [plan, setPlan] = useState<any>(null);
  const send = (dry_run: boolean) =>
    run(
      dry_run ? "dry" : "go",
      async () => {
        const r = await api("/broadcasts", "POST", { kind, crop, upazila, body, dry_run });
        if (dry_run) setPlan(r);
        else {
          setPlan(null);
          setBody("");
          d.reload();
        }
      },
      dry_run ? undefined : t("Alert sent", "বার্তা পাঠানো হয়েছে"),
    );
  const names: Record<string, string> = {
    weather: t("Weather", "আবহাওয়া"),
    pest: t("Pest or disease", "পোকা বা রোগ"),
    input: t("Input supply", "উপকরণ সরবরাহ"),
    general: t("Other", "অন্যান্য"),
  };
  const edit = (f: () => void) => {
    f();
    setPlan(null);
  };
  return (
    <Page title={t("SMS alerts", "এসএমএস বার্তা")}>
      {d.data && !d.data.live && (
        <Note tone="warn">
          {t(
            "No SMS gateway is connected. Alerts are recorded but not delivered.",
            "এসএমএস গেটওয়ে যুক্ত নেই। বার্তা রাখা হয়, কিন্তু পাঠানো হয় না।",
          )}
        </Note>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title={t("New alert", "নতুন বার্তা")}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              send(true);
            }}
          >
            <Choice
              label={t("About", "বিষয়")}
              value={kind}
              onChange={(v) => edit(() => setKind(v))}
              columns="grid-cols-2"
              options={Object.entries(names).map(([value, label]) => ({ value, label }))}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("Upazila", "উপজেলা")} optional={!user.scope}>
                <input disabled={!!user.scope} value={user.scope ?? upazila} onChange={(e) => edit(() => setUp(e.target.value))} />
              </Field>
              <Field label={t("Crop", "ফসল")}>
                <select value={crop} onChange={(e) => edit(() => setCrop(e.target.value))}>
                  <option value="">{t("All crops", "সব ফসল")}</option>
                  {Object.keys(CROPS).map((c) => (
                    <option key={c} value={c}>
                      {L.crop(c)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field
              label={t("Message", "বার্তা")}
              hint={t(`${body.length} letters. A Bangla SMS holds 70.`, `${n(body.length)} অক্ষর। একটি বাংলা এসএমএসে ৭০ অক্ষর ধরে।`)}
            >
              <textarea
                lang="bn"
                rows={4}
                maxLength={600}
                required
                minLength={5}
                value={body}
                onChange={(e) => edit(() => setBody(e.target.value))}
              />
            </Field>
            {plan ? (
              <div className="space-y-3 rounded-lg bg-sunken p-4">
                <p>
                  {t(
                    `${plan.recipients} farmers, ${plan.segments_each} SMS each, ${plan.segments_total} SMS in total.`,
                    `${n(plan.recipients)} জন কৃষক, প্রতিজনে ${n(plan.segments_each)}টি, মোট ${n(plan.segments_total)}টি এসএমএস।`,
                  )}
                </p>
                <Button disabled={!plan.recipients} busy={busy === "go"} onClick={() => send(false)}>
                  {t(`Send to ${plan.recipients} farmers`, `${n(plan.recipients)} জনকে পাঠান`)}
                </Button>
              </div>
            ) : (
              <Button type="submit" variant="quiet" busy={busy === "dry"}>
                {t("Check audience and cost", "প্রাপক ও খরচ দেখুন")}
              </Button>
            )}
          </form>
        </Section>
        <Section title={t("Sent", "পাঠানো")}>
          <Loading of={d}>
            {d.data?.items.length ? (
              <ul className="divide-y divide-line">
                {d.data.items.map((b: any) => (
                  <li key={b.id} className="space-y-1 py-3">
                    <div className="flex flex-wrap gap-2">
                      <Badge>{names[b.kind]}</Badge>
                      <span className="text-muted">
                        {b.audience} · {when(b.created_at, prefs.lang)}
                      </span>
                    </div>
                    <p>{b.body}</p>
                    <p className="text-sm text-muted">
                      {Object.entries(b.status)
                        .map(([k, v]) => `${n(v as number)} ${k}`)
                        .join(", ")}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">{t("No alerts yet.", "এখনো কোনো বার্তা নেই।")}</p>
            )}
          </Loading>
        </Section>
      </div>
    </Page>
  );
}

export function Trust() {
  const { t, n, prefs } = useKit();
  const user = useUser()!;
  const { busy, run } = useAction();
  const risk = useLoad<any[]>(() => api("/risk")),
    log = useLoad<any[]>(() => api("/audit?limit=60"));
  const [check, setCheck] = useState<any>(null),
    [cp, setCp] = useState<any>(null);
  const say = (r: any) =>
    (
      ({
        land: t(`Declared ${r.declared} decimals, measured ${r.measured}`, `ঘোষিত ${n(r.declared)} শতক, মাপা ${n(r.measured)}`),
        phone: t(`${r.count} farmers share one phone number`, `${n(r.count)} জন কৃষকের একই ফোন নম্বর`),
        burst: t(`${r.count} collections within 10 minutes`, `১০ মিনিটে ${n(r.count)}টি বিতরণ`),
        pin: t(`${r.count} wrong PIN attempts`, `${n(r.count)} বার ভুল পিন`),
      }) as Record<string, string>
    )[r.kind];
  return (
    <Page
      title={t("Audit", "নিরীক্ষা")}
      lead={t(
        "Every request, approval and handover is linked to the one before it, so later edits show.",
        "প্রতিটি আবেদন, অনুমোদন ও বিতরণ আগেরটির সঙ্গে যুক্ত, তাই পরে বদলালে ধরা পড়ে।",
      )}
      actions={
        <>
          {user.role === "hq" && (
            <Button
              variant="quiet"
              busy={busy === "cp"}
              onClick={() => run("cp", async () => setCp(await api("/audit/checkpoint", "POST")))}
            >
              {t("Sign a checkpoint", "চেকপয়েন্ট স্বাক্ষর")}
            </Button>
          )}
          <Button
            busy={busy === "v"}
            icon={<ShieldCheck className="h-5 w-5" />}
            onClick={() => run("v", async () => setCheck(await api("/audit/verify", "POST")))}
          >
            {t("Check the whole log", "পুরো লগ যাচাই")}
          </Button>
        </>
      }
    >
      {check && (
        <div role="status">
          <Note tone={check.valid ? "ok" : "danger"}>
            {check.valid ? (
              <>
                <strong>{t("Log is intact.", "লগ অক্ষত।")}</strong>{" "}
                {t(
                  `${check.checked} records and ${check.checkpoints} signed checkpoints checked.`,
                  `${n(check.checked)}টি রেকর্ড ও ${n(check.checkpoints)}টি স্বাক্ষরিত চেকপয়েন্ট যাচাই হয়েছে।`,
                )}
              </>
            ) : (
              <>
                <strong>{t("Log has been changed.", "লগ বদলানো হয়েছে।")}</strong>{" "}
                {t(`Record ${check.broken_at}: ${check.reason}.`, `রেকর্ড ${n(check.broken_at)}: ${check.reason}`)}
              </>
            )}
          </Note>
        </div>
      )}
      {cp && (
        <Note>
          <strong>
            {t("Checkpoint", "চেকপয়েন্ট")} {cp.seq}
          </strong>
          <p>
            {t(
              "Email this to your donor. It proves the log up to this point was not rewritten later.",
              "এটি দাতাকে ইমেইল করুন। এতে প্রমাণ থাকে যে এই পর্যন্ত লগ পরে বদলানো হয়নি।",
            )}
          </p>
          <p className="mt-2 select-all break-all font-mono text-xs">
            {cp.seq}:{cp.hash}
            <br />
            {cp.signature}
            <br />
            {cp.public_key}
          </p>
        </Note>
      )}
      <Section title={t("Worth checking", "যাচাই করা দরকার")}>
        <p className="mb-3 text-muted">
          {t("These are reasons to visit, not proof of wrongdoing.", "এগুলো পরিদর্শনের কারণ, অনিয়মের প্রমাণ নয়।")}
        </p>
        <Loading of={risk}>
          {risk.data?.length ? (
            <ul className="divide-y divide-line">
              {risk.data.map((r, i) => (
                <li key={i} className="flex gap-3 py-3">
                  <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warn" />
                  <div>
                    <div className="font-semibold">{say(r)}</div>
                    <div className="text-sm text-muted">
                      {r.title}
                      {r.where && ` · ${r.where}`}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t("Nothing unusual.", "অস্বাভাবিক কিছু নেই।")}</p>
          )}
        </Loading>
      </Section>
      <Section title={t("Latest records", "সর্বশেষ রেকর্ড")}>
        <Loading of={log}>
          <Table
            caption={t("Audit log", "নিরীক্ষা লগ")}
            rows={log.data ?? []}
            rowKey={(e) => e.seq}
            empty=""
            cols={[
              { head: "#", cell: (e) => n(e.seq) },
              { head: t("When", "কখন"), cell: (e) => when(e.at, prefs.lang) },
              { head: t("Who", "কে"), cell: (e) => e.actor },
              { head: t("What", "কী"), cell: (e) => <span className="font-mono text-sm">{e.action}</span> },
              { head: t("Record", "রেকর্ড"), cell: (e) => <span className="break-all font-mono text-sm">{e.entity_id.slice(0, 12)}</span> },
              { head: t("Hash", "হ্যাশ"), cell: (e) => <span className="font-mono text-sm text-muted">{e.hash.slice(0, 10)}</span> },
            ]}
          />
        </Loading>
      </Section>
    </Page>
  );
}
