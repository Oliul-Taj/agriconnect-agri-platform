import { useState } from "react";
import { UserPlus } from "lucide-react";
import { api, setSession, User } from "./api";
import { Badge, Button, Field, Loading, Modal, Note, Page, Section, Table, useAction, useKit, useLoad } from "./ui";
import { useUser } from "./shell";

interface Role {
  id: string;
  en: string;
  bn: string;
  scope_en: string | null;
  scope_bn: string | null;
}
type Member = User & { is_active: boolean; password?: string };

export function Team() {
  const { t } = useKit();
  const me = useUser()!;
  const { busy, run } = useAction();
  const d = useLoad<{ roles: Role[]; members: Member[] }>(() => api("/team"));
  const [add, setAdd] = useState(false),
    [role, setRole] = useState(""),
    [fresh, setFresh] = useState<Member | null>(null);
  const r = d.data?.roles.find((x) => x.id === (role || d.data?.roles[0].id));
  return (
    <Page
      title={t("Team", "কর্মী")}
      actions={
        <Button icon={<UserPlus className="h-5 w-5" />} onClick={() => setAdd(true)}>
          {t("Add person", "কর্মী যোগ করুন")}
        </Button>
      }
    >
      <Loading of={d}>
        {d.data && (
          <Section title={t("People with access", "যাঁদের প্রবেশাধিকার আছে")}>
            <Table
              caption={t("Team", "কর্মী")}
              rows={d.data.members}
              rowKey={(m) => m.id}
              empty=""
              cols={[
                {
                  head: t("Name", "নাম"),
                  cell: (m) => (
                    <>
                      <span className="font-semibold">{m.full_name}</span>
                      <br />
                      <span className="break-all text-sm text-muted">{m.email}</span>
                    </>
                  ),
                },
                {
                  head: t("Role", "ভূমিকা"),
                  cell: (m) => {
                    const x = d.data!.roles.find((y) => y.id === m.role)!;
                    return (
                      <>
                        {t(x.en, x.bn)}
                        {m.scope && ` · ${m.scope}`}
                      </>
                    );
                  },
                },
                {
                  head: t("Access", "প্রবেশ"),
                  cell: (m) => <Badge tone={m.is_active ? "ok" : "plain"}>{m.is_active ? t("Active", "চালু") : t("Off", "বন্ধ")}</Badge>,
                },
                {
                  head: t("Action", "করণীয়"),
                  right: true,
                  cell: (m) =>
                    m.id === me.id ? (
                      <span className="text-muted">{t("You", "আপনি")}</span>
                    ) : (
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          variant="quiet"
                          busy={busy === m.id + "p"}
                          onClick={() =>
                            confirm(t(`Reset the password for ${m.full_name}?`, `${m.full_name}-এর পাসওয়ার্ড নতুন করবেন?`)) &&
                            run(m.id + "p", async () => setFresh(await api(`/team/${m.id}/reset-password`, "POST")))
                          }
                        >
                          {t("New password", "নতুন পাসওয়ার্ড")}
                        </Button>
                        <Button
                          variant={m.is_active ? "danger" : "quiet"}
                          busy={busy === m.id}
                          onClick={() =>
                            run(m.id, async () => {
                              await api(`/team/${m.id}/active?on=${!m.is_active}`, "POST");
                              d.reload();
                            })
                          }
                        >
                          {m.is_active ? t("Turn off", "বন্ধ করুন") : t("Turn on", "চালু করুন")}
                        </Button>
                      </div>
                    ),
                },
              ]}
            />
          </Section>
        )}
      </Loading>
      <Modal title={t("Add person", "কর্মী যোগ করুন")} open={add} onClose={() => setAdd(false)}>
        {d.data && r && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const f = Object.fromEntries(new FormData(e.currentTarget));
              run("add", async () => {
                const m = await api("/team", "POST", { ...f, role: r.id });
                setAdd(false);
                setFresh(m);
                d.reload();
              });
            }}
          >
            <Field label={t("Name", "নাম")}>
              <input name="full_name" required minLength={2} autoComplete="off" />
            </Field>
            <Field label={t("Email", "ইমেইল")}>
              <input name="email" type="email" required autoComplete="off" />
            </Field>
            <Field label={t("Role", "ভূমিকা")}>
              <select value={r.id} onChange={(e) => setRole(e.target.value)}>
                {d.data.roles.map((x) => (
                  <option key={x.id} value={x.id}>
                    {t(x.en, x.bn)}
                  </option>
                ))}
              </select>
            </Field>
            {r.scope_en && (
              <Field label={t(r.scope_en, r.scope_bn!)}>
                <input name="scope" required />
              </Field>
            )}
            <Button type="submit" busy={busy === "add"}>
              {t("Add person", "যোগ করুন")}
            </Button>
          </form>
        )}
      </Modal>
      <Modal title={t("Temporary password", "অস্থায়ী পাসওয়ার্ড")} open={!!fresh} onClose={() => setFresh(null)}>
        {fresh && (
          <div className="space-y-3">
            <p>{t("Give this to them privately. It is shown only once.", "এটি তাঁকে গোপনে দিন। একবারই দেখানো হবে।")}</p>
            <p className="select-all break-all rounded-lg bg-sunken p-4 text-center font-mono text-xl">{fresh.password}</p>
            <Note>{fresh.email}</Note>
          </div>
        )}
      </Modal>
    </Page>
  );
}
export function PasswordForm({ onDone }: { onDone: () => void }) {
  const { t } = useKit();
  const { busy, run } = useAction();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget));
        run(
          "p",
          async () => {
            setSession(await api("/auth/password", "POST", f));
            onDone();
          },
          t("Password changed", "পাসওয়ার্ড বদলেছে"),
        );
      }}
    >
      <Field label={t("Current password", "বর্তমান পাসওয়ার্ড")}>
        <input name="current" type="password" autoComplete="current-password" required />
      </Field>
      <Field label={t("New password", "নতুন পাসওয়ার্ড")} hint={t("At least 10 characters", "অন্তত ১০ অক্ষর")}>
        <input name="new" type="password" autoComplete="new-password" minLength={10} required />
      </Field>
      <Button type="submit" busy={!!busy}>
        {t("Change password", "পাসওয়ার্ড বদলান")}
      </Button>
    </form>
  );
}
