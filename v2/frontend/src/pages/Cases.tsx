import { useState } from "react";
import { Camera, Check, Volume2 } from "lucide-react";
import { api, ApiError } from "../kit/api";
import {
  Badge,
  Button,
  Choice,
  Field,
  Loading,
  Meter,
  Modal,
  Note,
  Page,
  SecureImg,
  speak,
  useAction,
  useKit,
  useLoad,
  when,
} from "../kit/ui";
import { go, useUser } from "../kit/shell";
import { cached, enqueue } from "../lib/offline";
import { caseStatus, useLabels } from "../lib/labels";

export function CaseCard({ c, cat, onAnswer }: { c: any; cat: any; onAnswer?: () => void }) {
  const { t, n, prefs } = useKit();
  const L = useLabels();
  const [e, b, tone] = caseStatus[c.status],
    steps = prefs.lang === "bn" ? c.steps_bn : c.steps_en,
    say = c.answer || steps;
  return (
    <article className="card grid gap-4 p-4 sm:p-5 md:grid-cols-[1fr_auto]">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold">{c.farmer.name}</h2>
          <Badge tone={tone}>{t(e, b)}</Badge>
          {c.urgent && c.status !== "closed" && <Badge tone="danger">{t("Spreads fast", "দ্রুত ছড়ায়")}</Badge>}
        </div>
        <p className="text-muted">
          {L.crop(c.crop)} · {c.farmer.upazila} · {when(c.created_at, prefs.lang)}
        </p>
        <ul className="flex flex-wrap gap-2">
          {c.symptoms.map((s: string) => (
            <li key={s}>
              <Badge>{t(cat.symptoms[s].en, cat.symptoms[s].bn)}</Badge>
            </li>
          ))}
        </ul>
        {c.note && <p>{c.note}</p>}
        {c.status !== "closed" && c.candidates.length > 0 && (
          <div className="max-w-md space-y-2">
            {c.candidates.map((x: any) => (
              <Meter
                key={x.id}
                label={t(x.en, x.bn)}
                value={x.score * 100}
                text={`${n(x.score * 100)}%`}
                tone={x.score >= 0.75 ? "ok" : "warn"}
              />
            ))}
          </div>
        )}
        {say && (
          <Note tone={c.answer ? "ok" : "brand"}>
            <div className="flex items-start gap-3">
              <div className="flex-1">
                <strong className="block">
                  {c.answer ? t("Agronomist's advice", "কৃষিবিদের পরামর্শ") : t("Do this first", "আগে এটা করুন")}
                </strong>
                {say}
              </div>
              <button
                aria-label={t("Read aloud", "পড়ে শোনান")}
                onClick={() => speak(say, prefs.lang)}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-surface"
              >
                <Volume2 className="h-6 w-6" />
              </button>
            </div>
          </Note>
        )}
        {c.status === "review" && !onAnswer && (
          <p>{t("Not certain enough to advise. An agronomist will answer.", "পরামর্শ দেওয়ার মতো নিশ্চিত নয়। একজন কৃষিবিদ উত্তর দেবেন।")}</p>
        )}
        {onAnswer && c.status !== "closed" && <Button onClick={onAnswer}>{t("Write advice", "পরামর্শ লিখুন")}</Button>}
      </div>
      {c.has_photo && (
        <SecureImg
          path={`/cases/${c.id}/photo`}
          alt={t("Crop photo", "ফসলের ছবি")}
          className="h-48 w-full rounded-lg object-cover md:w-64"
        />
      )}
    </article>
  );
}

export function Cases() {
  const { t } = useKit();
  const user = useUser()!;
  const { busy, run } = useAction();
  const expert = user.role === "agronomist";
  const [status, setStatus] = useState(expert ? "review" : "");
  const cat = useLoad<any>(() => cached("/cases/catalogue"));
  const d = useLoad<any[]>(() => cached(`/cases?status=${status}`), [status]);
  const [open, setOpen] = useState<any>(null),
    [text, setText] = useState(""),
    [cond, setCond] = useState("");
  return (
    <Page title={expert ? t("Questions for you", "আপনার জন্য প্রশ্ন") : t("Crop problems", "ফসলের সমস্যা")}>
      <Choice
        hideLabel
        label={t("Status", "অবস্থা")}
        value={status}
        onChange={setStatus}
        columns="grid-cols-2 sm:grid-cols-4"
        options={[
          { value: "review", label: t("With agronomist", "কৃষিবিদের কাছে") },
          { value: "advised", label: t("First steps given", "প্রাথমিক পরামর্শ") },
          { value: "closed", label: t("Answered", "উত্তর দেওয়া") },
          { value: "", label: t("All", "সব") },
        ]}
      />
      <Loading of={d}>
        <Loading of={cat}>
          <div className="space-y-4">
            {d.data?.length ? (
              d.data.map((c) => (
                <CaseCard
                  key={c.id}
                  c={c}
                  cat={cat.data}
                  onAnswer={
                    expert
                      ? () => {
                          setOpen(c);
                          setCond(c.condition ?? "");
                          setText("");
                        }
                      : undefined
                  }
                />
              ))
            ) : (
              <p className="card p-6 text-muted">
                {expert
                  ? t("All caught up.", "সব উত্তর দেওয়া হয়েছে।")
                  : t("No cases here. Open a farmer to report a crop problem.", "এখানে কিছু নেই। সমস্যা জানাতে একজন কৃষকের পাতা খুলুন।")}
              </p>
            )}
          </div>
        </Loading>
      </Loading>
      <Modal wide title={t("Write advice", "পরামর্শ লিখুন")} open={!!open} onClose={() => setOpen(null)}>
        {open && cat.data && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                "a",
                async () => {
                  await api(`/cases/${open.id}/answer`, "POST", { condition: cond || null, answer: text });
                  setOpen(null);
                  d.reload();
                },
                t("Advice sent to the farmer", "কৃষকের কাছে পরামর্শ পাঠানো হয়েছে"),
              );
            }}
          >
            <Field label={t("Condition", "রোগ বা সমস্যা")}>
              <select value={cond} onChange={(e) => setCond(e.target.value)}>
                <option value="">{t("Something else", "অন্য কিছু")}</option>
                {cat.data.conditions
                  .filter((c: any) => c.crops.includes(open.crop))
                  .map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {t(c.en, c.bn)}
                    </option>
                  ))}
              </select>
            </Field>
            {cond && (
              <Button variant="plain" onClick={() => setText(cat.data.conditions.find((c: any) => c.id === cond).steps_bn)}>
                {t("Start from the standard first steps", "প্রচলিত প্রাথমিক পদক্ষেপ দিয়ে শুরু করুন")}
              </Button>
            )}
            <Field
              label={t("Advice, in simple Bangla", "সহজ বাংলায় পরামর্শ")}
              hint={t(
                "Give dose, water volume and safe waiting days if you name any chemical.",
                "কোনো রাসায়নিকের নাম দিলে মাত্রা, পানির পরিমাণ ও নিরাপদ অপেক্ষার দিন লিখুন।",
              )}
            >
              <textarea lang="bn" rows={5} required minLength={5} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
            <Button type="submit" busy={!!busy}>
              {t("Send advice by SMS", "এসএমএসে পরামর্শ পাঠান")}
            </Button>
          </form>
        )}
      </Modal>
    </Page>
  );
}

export function NewCase({ farmerId }: { farmerId: string }) {
  const { t, toast } = useKit();
  const { busy, run } = useAction();
  const cat = useLoad<any>(() => cached("/cases/catalogue")),
    farmer = useLoad<any>(() => cached(`/farmers/${farmerId}`), [farmerId]);
  const [crop, setCrop] = useState<string | null>(null),
    [picked, setPicked] = useState<string[]>([]),
    [note, setNote] = useState(""),
    [photo, setPhoto] = useState<File | null>(null),
    [result, setResult] = useState<any>(null);
  const c = crop ?? farmer.data?.crop,
    list = cat.data?.crops.find((x: any) => x.id === c)?.symptoms ?? [];
  const submit = () =>
    run("s", async () => {
      const data = { farmer_id: farmerId, crop: c, symptoms: picked, note };
      try {
        let r = await api("/cases", "POST", data);
        if (photo) {
          const fd = new FormData();
          fd.append("photo", photo);
          try {
            r = await api(`/cases/${r.id}/photo`, "POST", fd);
          } catch (e) {
            toast(t("Saved, but the photo did not upload: ", "রাখা হয়েছে, কিন্তু ছবি যায়নি: ") + (e as Error).message, "error");
          }
        }
        setResult(r);
      } catch (e) {
        if ((e as ApiError).status !== 0) throw e;
        await enqueue({ type: "case.create", data, label: `${farmer.data?.name}: ${t("crop problem", "ফসলের সমস্যা")}` });
        toast(
          t(
            "Saved on this phone without the photo. It will be sent when there is signal.",
            "ছবি ছাড়া ফোনে রাখা হয়েছে। নেটওয়ার্ক পেলে পাঠানো হবে।",
          ),
          "info",
        );
        go("sync");
      }
    });
  const issue: Record<string, string> = {
    dark: t("The photo is too dark. Take it again in daylight.", "ছবি অন্ধকার। দিনের আলোয় আবার তুলুন।"),
    bright: t("The photo is too bright. Turn away from the sun.", "ছবিতে আলো বেশি। সূর্যের দিক থেকে ঘুরে তুলুন।"),
    blurry: t("The photo is blurry. Hold still, about a hand's length away.", "ছবি ঝাপসা। এক হাত দূরে স্থির রেখে তুলুন।"),
  };
  if (result)
    return (
      <Page title={t("Result", "ফলাফল")}>
        {result.photo_issue && <Note tone="warn">{issue[result.photo_issue]}</Note>}
        <CaseCard c={result} cat={cat.data} />
        <Button variant="quiet" onClick={() => go(`farmers/${farmerId}`)}>
          {t("Back to farmer", "কৃষকের পাতায় ফিরুন")}
        </Button>
      </Page>
    );
  return (
    <Page title={t("Check a crop problem", "ফসলের সমস্যা দেখুন")} lead={farmer.data?.name}>
      <Loading of={cat}>
        <Loading of={farmer}>
          {cat.data && (
            <div className="space-y-6">
              <Choice
                label={t("Crop", "ফসল")}
                value={c}
                onChange={(x) => {
                  setCrop(x);
                  setPicked([]);
                }}
                columns="grid-cols-3 sm:grid-cols-6"
                options={cat.data.crops.map((x: any) => ({ value: x.id, label: t(x.en, x.bn) }))}
              />
              <fieldset>
                <legend className="mb-2 font-semibold">
                  {t("What do you see? Tick all that match.", "কী দেখছেন? যা মেলে সব টিক দিন।")}
                </legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {list.map((s: string) => {
                    const on = picked.includes(s);
                    return (
                      <label
                        key={s}
                        className={`flex min-h-[60px] cursor-pointer items-center gap-3 rounded-lg border p-3 text-lg ${on ? "border-brand bg-tint ring-1 ring-brand" : "border-muted/60 bg-surface"}`}
                      >
                        <input
                          type="checkbox"
                          className="h-6 w-6 shrink-0 accent-[rgb(var(--brand))]"
                          checked={on}
                          onChange={() => setPicked(on ? picked.filter((x) => x !== s) : [...picked, s])}
                        />
                        {t(cat.data.symptoms[s].en, cat.data.symptoms[s].bn)}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <div>
                <label className="flex min-h-[60px] cursor-pointer items-center justify-center gap-3 rounded-lg border-2 border-dashed border-muted bg-surface p-4 font-semibold focus-within:border-brand">
                  {photo ? <Check className="h-6 w-6 text-ok" /> : <Camera className="h-6 w-6" />}
                  {photo ? photo.name : t("Take a close photo of the leaf", "পাতার কাছ থেকে ছবি তুলুন")}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>
              <Field label={t("Anything else", "আর কিছু")} optional>
                <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <Button size="lg" disabled={!picked.length} busy={!!busy} onClick={submit} className="w-full sm:w-auto">
                {t("Check", "দেখুন")}
              </Button>
            </div>
          )}
        </Loading>
      </Loading>
    </Page>
  );
}
