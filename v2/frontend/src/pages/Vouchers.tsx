import React, { useEffect, useRef, useState } from "react";
import { Camera, Check, PackagePlus, Plus, Printer } from "lucide-react";
import { api } from "../kit/api";
import { Badge, Button, Choice, Field, Loading, Modal, Note, Page, Section, Table, useAction, useKit, useLoad, when } from "../kit/ui";
import { useUser } from "../kit/shell";
import { uid } from "../lib/offline";
import { useLabels, voucherStatus } from "../lib/labels";

export function Vouchers() {
  const { t, n, prefs } = useKit();
  const L = useLabels();
  const user = useUser()!;
  const { busy, run } = useAction();
  const [status, setStatus] = useState(user.role === "hq" ? "pending" : "");
  const d = useLoad<any[]>(() => api(`/vouchers?status=${status}`), [status]);
  const [card, setCard] = useState<any>(null),
    [reject, setReject] = useState<any>(null),
    [why, setWhy] = useState(""),
    [pin, setPin] = useState<any>(null),
    [create, setCreate] = useState(false);
  const decide = (v: any, approve: boolean, note = "") =>
    run(
      v.id,
      async () => {
        const r = await api(`/vouchers/${v.id}/decision`, "POST", { approve, note });
        setReject(null);
        if (r.sandbox_pin) setPin(r);
        d.reload();
      },
      approve ? t("Approved", "অনুমোদিত") : t("Rejected", "বাতিল করা হয়েছে"),
    );
  return (
    <Page
      title={t("Vouchers", "ভাউচার")}
      lead={user.role === "hq" ? t("You cannot approve requests you made yourself.", "নিজের করা আবেদন নিজে অনুমোদন করা যায় না।") : undefined}
      actions={
        user.role === "hq" && (
          <Button variant="quiet" icon={<Plus className="h-5 w-5" />} onClick={() => setCreate(true)}>
            {t("New programme", "নতুন কর্মসূচি")}
          </Button>
        )
      }
    >
      <Choice
        hideLabel
        label={t("Status", "অবস্থা")}
        value={status}
        onChange={setStatus}
        columns="grid-cols-2 sm:grid-cols-5"
        options={[
          { value: "pending", label: t("To approve", "অনুমোদন বাকি") },
          { value: "issued", label: t("Ready", "প্রস্তুত") },
          { value: "part_redeemed", label: t("Partly collected", "আংশিক") },
          { value: "redeemed", label: t("Collected", "নেওয়া হয়েছে") },
          { value: "", label: t("All", "সব") },
        ]}
      />
      <Loading of={d}>
        {d.data && (
          <div className="card p-4 sm:p-5">
            <Table
              caption={t("Vouchers", "ভাউচার")}
              rows={d.data}
              rowKey={(v) => v.id}
              empty={t("Nothing here.", "এখানে কিছু নেই।")}
              cols={[
                {
                  head: t("Farmer", "কৃষক"),
                  cell: (v) => (
                    <>
                      <span className="font-semibold">{v.farmer.name}</span>
                      <br />
                      <span className="text-sm text-muted">{v.farmer.upazila}</span>
                    </>
                  ),
                },
                {
                  head: t("Input", "উপকরণ"),
                  cell: (v) => (
                    <>
                      {n(v.qty)} {L.unit(v.unit)} {L.item(v.item)}
                    </>
                  ),
                },
                {
                  head: t("Status", "অবস্থা"),
                  cell: (v) => {
                    const [e, b, tone] = voucherStatus[v.status];
                    return <Badge tone={tone}>{t(e, b)}</Badge>;
                  },
                },
                { head: t("Requested", "আবেদন"), cell: (v) => when(v.created_at, prefs.lang, false) },
                {
                  head: t("Action", "করণীয়"),
                  right: true,
                  cell: (v) =>
                    v.status === "pending" && user.role === "hq" && v.requested_by !== user.id ? (
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="quiet"
                          onClick={() => {
                            setWhy("");
                            setReject(v);
                          }}
                        >
                          {t("Reject", "বাতিল")}
                        </Button>
                        <Button busy={busy === v.id} onClick={() => decide(v, true)}>
                          {t("Approve", "অনুমোদন")}
                        </Button>
                      </div>
                    ) : ["issued", "part_redeemed"].includes(v.status) && user.role !== "donor" ? (
                      <Button variant="quiet" onClick={() => run("card", async () => setCard(await api(`/vouchers/${v.id}/card`)))}>
                        {t("Show card", "কার্ড দেখুন")}
                      </Button>
                    ) : (
                      <span className="text-muted">–</span>
                    ),
                },
              ]}
            />
          </div>
        )}
      </Loading>
      <Modal title={t("Reject request", "আবেদন বাতিল")} open={!!reject} onClose={() => setReject(null)}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            decide(reject, false, why);
          }}
        >
          <Field label={t("Reason", "কারণ")} hint={t("The officer will see this", "কর্মকর্তা এটি দেখতে পাবেন")}>
            <textarea rows={3} required minLength={3} value={why} onChange={(e) => setWhy(e.target.value)} />
          </Field>
          <Button type="submit" variant="danger" busy={!!busy}>
            {t("Reject request", "আবেদন বাতিল করুন")}
          </Button>
        </form>
      </Modal>
      <Modal title={t("Farmer's PIN", "কৃষকের পিন")} open={!!pin} onClose={() => setPin(null)}>
        {pin && (
          <div className="space-y-3">
            <p>{t("Demo only: no real SMS was sent, so the PIN is shown here.", "শুধু ডেমো: আসল এসএমএস যায়নি, তাই পিন এখানে দেখানো হলো।")}</p>
            <p className="rounded-lg bg-sunken p-4 text-center font-mono text-2xl">
              {pin.code} · {pin.sandbox_pin}
            </p>
          </div>
        )}
      </Modal>
      <Modal title={t("Voucher card", "ভাউচার কার্ড")} open={!!card} onClose={() => setCard(null)}>
        {card && (
          <div>
            <div id="print" className="rounded-xl border-2 border-ink p-4 text-center">
              <div className="mx-auto w-52" dangerouslySetInnerHTML={{ __html: card.qr_svg }} />
              <div className="font-mono text-2xl font-bold tracking-widest">{card.code}</div>
              <div className="mt-2 text-lg font-semibold">{card.farmer.name}</div>
              <div>
                {n(card.qty - card.redeemed_qty)} {L.unit(card.unit)} {L.item(card.item)}
              </div>
              <div className="mt-2 text-sm">
                {t("The PIN comes by SMS. Never write it on this card.", "পিন এসএমএসে আসবে। এই কার্ডে পিন লিখবেন না।")}
              </div>
            </div>
            <Button className="no-print mt-4 w-full" icon={<Printer className="h-5 w-5" />} onClick={() => print()}>
              {t("Print", "প্রিন্ট করুন")}
            </Button>
          </div>
        )}
      </Modal>
      <NewProgramme open={create} onClose={() => setCreate(false)} />
    </Page>
  );
}
function NewProgramme({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useKit();
  const { busy, run } = useAction();
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as any;
    run(
      "p",
      async () => {
        await api("/programmes", "POST", {
          ...f,
          total_qty: +f.total_qty,
          max_per_farmer: +f.max_per_farmer,
          unit_value_bdt: +f.unit_value_bdt || 0,
        });
        onClose();
      },
      t("Programme created", "কর্মসূচি তৈরি হয়েছে"),
    );
  };
  return (
    <Modal title={t("New programme", "নতুন কর্মসূচি")} open={open} onClose={onClose}>
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Name in English", "ইংরেজি নাম")} className="sm:col-span-2">
          <input name="name" required minLength={3} />
        </Field>
        <Field label={t("Name in Bangla", "বাংলা নাম")} className="sm:col-span-2" optional>
          <input name="name_bn" lang="bn" />
        </Field>
        <Field label={t("Input", "উপকরণ")}>
          <input name="item" required placeholder="Urea" />
        </Field>
        <Field label={t("Unit", "একক")}>
          <select name="unit">
            <option>kg</option>
            <option>bag</option>
            <option>litre</option>
          </select>
        </Field>
        <Field label={t("Total quantity", "মোট পরিমাণ")}>
          <input name="total_qty" type="number" min="1" step="any" required />
        </Field>
        <Field label={t("Limit per farmer", "জনপ্রতি সীমা")}>
          <input name="max_per_farmer" type="number" min="0.1" step="any" required />
        </Field>
        <Field label={t("Value per unit, taka", "প্রতি এককের মূল্য, টাকা")} optional>
          <input name="unit_value_bdt" type="number" min="0" step="any" />
        </Field>
        <Field label={t("Last day", "শেষ দিন")}>
          <input name="ends_on" type="date" required />
        </Field>
        <Button type="submit" busy={!!busy} className="sm:col-span-2">
          {t("Create programme", "কর্মসূচি তৈরি করুন")}
        </Button>
      </form>
    </Modal>
  );
}

function Scanner({ onCode }: { onCode: (c: string) => void }) {
  const { t } = useKit();
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let stream: MediaStream | undefined,
      timer = 0,
      live = true;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!live) {
          stream.getTracks().forEach((x) => x.stop());
          return;
        }
        video.current!.srcObject = stream;
        await video.current!.play();
        const det = new (window as any).BarcodeDetector({ formats: ["qr_code"] });
        timer = window.setInterval(async () => {
          const r = await det.detect(video.current!).catch(() => []);
          if (r[0] && live) {
            live = false;
            onCode(r[0].rawValue);
          }
        }, 300);
      } catch {
        if (live) setError(t("The camera could not open. Type the 8-letter code instead.", "ক্যামেরা খোলা যায়নি। ৮ অক্ষরের কোড লিখুন।"));
      }
    })();
    return () => {
      live = false;
      clearInterval(timer);
      stream?.getTracks().forEach((x) => x.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return error ? (
    <p role="alert">{error}</p>
  ) : (
    <video
      ref={video}
      muted
      playsInline
      aria-label={t("Point the camera at the QR code", "কিউআর কোডের দিকে ক্যামেরা ধরুন")}
      className="aspect-square w-full rounded-xl bg-ink object-cover"
    />
  );
}

export function Counter() {
  const { t, n, prefs } = useKit();
  const L = useLabels();
  const { busy, run } = useAction();
  const shop = useLoad<any>(() => api("/dealer/shop"));
  const [code, setCode] = useState(""),
    [v, setV] = useState<any>(null),
    [qty, setQty] = useState(""),
    [pin, setPin] = useState(""),
    [rid, setRid] = useState(uid()),
    [done, setDone] = useState<any>(null),
    [scan, setScan] = useState(false),
    [stock, setStock] = useState(false);
  const canScan = "BarcodeDetector" in window;
  const find = (c: string) =>
    run("find", async () => {
      const r = await api("/dealer/lookup", "POST", { code: c });
      setCode(c);
      setV(r);
      setQty(String(r.remaining));
      setPin("");
      setRid(uid());
      setDone(null);
    });
  const reset = () => {
    setV(null);
    setDone(null);
    setCode("");
    setPin("");
  };
  const redeem = () =>
    run("redeem", async () => {
      const r = await api("/dealer/redeem", "POST", { request_id: rid, code, pin, qty: Number(qty) });
      setDone(r);
      setV(null);
      shop.reload();
    }).then((ok) => {
      if (!ok) setPin("");
    });
  return (
    <Page title={t("Counter", "কাউন্টার")}>
      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <Section title={done ? t("Give the goods", "মাল দিন") : v ? v.farmer_name : t("1. Find the voucher", "১. ভাউচার খুঁজুন")}>
          {done ? (
            <div className="space-y-4">
              <div role="status" className="rounded-xl bg-brand p-6 text-center text-on-brand">
                <Check className="mx-auto h-12 w-12" />
                <div className="font-display text-4xl font-bold">
                  {n(done.qty, 1)} {L.unit(done.unit)}
                </div>
                <div className="text-xl">{L.item(done.item)}</div>
                <div className="mt-2">{done.farmer_name}</div>
              </div>
              <p>
                {done.remaining > 0
                  ? t(
                      `${done.remaining} ${done.unit} still left on this voucher.`,
                      `ভাউচারে আরও ${n(done.remaining)} ${L.unit(done.unit)} বাকি।`,
                    )
                  : t("Voucher fully used.", "ভাউচার পুরো ব্যবহার হয়েছে।")}
              </p>
              <p className="break-all font-mono text-xs text-muted">
                {t("Receipt", "রসিদ")} {done.audit_hash}
              </p>
              <Button size="lg" className="w-full" onClick={reset}>
                {t("Next farmer", "পরের কৃষক")}
              </Button>
            </div>
          ) : v ? (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                redeem();
              }}
            >
              <dl className="grid grid-cols-2 gap-3">
                {[
                  [t("Input", "উপকরণ"), L.item(v.item)],
                  [t("Left on voucher", "ভাউচারে বাকি"), `${n(v.remaining, 1)} ${L.unit(v.unit)}`],
                  [t("Your stock", "আপনার মজুত"), `${n(v.stock, 1)} ${L.unit(v.unit)}`],
                  [t("Area", "এলাকা"), v.upazila],
                ].map(([k, x]) => (
                  <div key={k} className="rounded-lg bg-sunken p-3">
                    <dt className="text-sm text-muted">{k}</dt>
                    <dd className="text-lg font-semibold">{x}</dd>
                  </div>
                ))}
              </dl>
              {v.locked ? (
                <Note tone="danger">
                  {t(
                    "Locked after 5 wrong PINs. Ask the farmer to contact the field officer.",
                    "৫ বার ভুল পিনে বন্ধ। কৃষককে মাঠ কর্মকর্তার সঙ্গে যোগাযোগ করতে বলুন।",
                  )}
                </Note>
              ) : v.remaining <= 0 || v.status === "cancelled" ? (
                <Note tone="warn">{t("Nothing left to collect on this voucher.", "এই ভাউচারে নেওয়ার মতো কিছু বাকি নেই।")}</Note>
              ) : v.expired ? (
                <Note tone="warn">{t("This programme has ended.", "এই কর্মসূচি শেষ হয়ে গেছে।")}</Note>
              ) : (
                <>
                  <Field
                    label={`${t("2. Quantity", "২. পরিমাণ")} (${L.unit(v.unit)})`}
                    error={
                      Number(qty) > v.remaining
                        ? t("More than what is left", "বাকির চেয়ে বেশি")
                        : Number(qty) > v.stock
                          ? t("More than your stock", "আপনার মজুতের চেয়ে বেশি")
                          : null
                    }
                  >
                    <input inputMode="decimal" className="text-2xl font-bold" value={qty} onChange={(e) => setQty(e.target.value)} />
                  </Field>
                  <Field label={t("3. Farmer types the 4-digit PIN", "৩. কৃষক ৪ সংখ্যার পিন লিখবেন")}>
                    <input
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={4}
                      className="text-center !text-3xl font-bold tracking-[0.5em]"
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                    />
                  </Field>
                  <Button
                    type="submit"
                    size="lg"
                    className="w-full"
                    busy={busy === "redeem"}
                    disabled={pin.length !== 4 || !(Number(qty) > 0) || Number(qty) > Math.min(v.remaining, v.stock)}
                  >
                    {t("Confirm", "নিশ্চিত করুন")} {n(Number(qty) || 0, 1)} {L.unit(v.unit)}
                  </Button>
                </>
              )}
              <Button variant="plain" onClick={reset}>
                {t("Start again", "আবার শুরু করুন")}
              </Button>
            </form>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                find(code);
              }}
            >
              {canScan && (
                <Button size="lg" variant="quiet" className="w-full" icon={<Camera className="h-6 w-6" />} onClick={() => setScan(true)}>
                  {t("Scan QR card", "কিউআর কার্ড স্ক্যান করুন")}
                </Button>
              )}
              <Field
                label={t("Voucher code", "ভাউচার কোড")}
                hint={t("8 letters and numbers from the card or SMS", "কার্ড বা এসএমএসের ৮ অক্ষর")}
              >
                <input
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  className="text-center font-mono !text-2xl uppercase tracking-widest"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </Field>
              <Button type="submit" size="lg" className="w-full" disabled={code.trim().length < 8} busy={busy === "find"}>
                {t("Find voucher", "ভাউচার খুঁজুন")}
              </Button>
            </form>
          )}
        </Section>
        <div className="space-y-5">
          <Loading of={shop}>
            {shop.data && (
              <>
                <Section
                  title={t("Stock", "মজুত")}
                  actions={
                    <Button variant="quiet" icon={<PackagePlus className="h-5 w-5" />} onClick={() => setStock(true)}>
                      {t("Add stock", "মজুত যোগ")}
                    </Button>
                  }
                >
                  <ul className="divide-y divide-line">
                    {shop.data.stock.map((s: any) => (
                      <li key={s.item} className="flex justify-between py-2">
                        <span>{L.item(s.item)}</span>
                        <span className={`text-lg font-bold ${s.qty < 100 ? "text-danger" : ""}`}>
                          {n(s.qty, 1)}
                          {s.qty < 100 && <span className="ml-2 text-sm">{t("Low", "কম")}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Section>
                <Section title={t("Given recently", "সম্প্রতি দেওয়া")}>
                  {shop.data.recent.length ? (
                    <ul className="divide-y divide-line">
                      {shop.data.recent.slice(0, 8).map((r: any) => (
                        <li key={r.id} className="flex justify-between gap-3 py-2">
                          <span>
                            {r.farmer_name}
                            <br />
                            <span className="text-sm text-muted">{when(r.at, prefs.lang)}</span>
                          </span>
                          <span className="text-right font-semibold">
                            {n(r.qty, 1)} {L.unit(r.unit)}
                            <br />
                            <span className="text-sm font-normal text-muted">{L.item(r.item)}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted">{t("Nothing yet.", "এখনো কিছু নেই।")}</p>
                  )}
                </Section>
              </>
            )}
          </Loading>
        </div>
      </div>
      <Modal title={t("Scan QR card", "কিউআর কার্ড স্ক্যান")} open={scan} onClose={() => setScan(false)}>
        <Scanner
          onCode={(c) => {
            setScan(false);
            find(c);
          }}
        />
      </Modal>
      <Modal title={t("Add stock", "মজুত যোগ")} open={stock} onClose={() => setStock(false)}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const f = Object.fromEntries(new FormData(e.currentTarget)) as any;
            run(
              "st",
              async () => {
                await api("/dealer/stock", "POST", { ...f, qty: Number(f.qty) });
                setStock(false);
                shop.reload();
              },
              t("Stock added", "মজুত যোগ হয়েছে"),
            );
          }}
        >
          <Field label={t("Input", "উপকরণ")}>
            <input name="item" list="items" required defaultValue={shop.data?.stock[0]?.item} />
          </Field>
          <datalist id="items">
            {shop.data?.stock.map((s: any) => (
              <option key={s.item}>{s.item}</option>
            ))}
          </datalist>
          <Field label={t("Quantity received", "প্রাপ্ত পরিমাণ")}>
            <input name="qty" type="number" min="0.1" step="any" required />
          </Field>
          <Field label={t("Delivery note or invoice number", "চালান বা ইনভয়েস নম্বর")}>
            <input name="reference" required minLength={2} />
          </Field>
          <Button type="submit" busy={busy === "st"}>
            {t("Add stock", "মজুত যোগ করুন")}
          </Button>
        </form>
      </Modal>
    </Page>
  );
}
