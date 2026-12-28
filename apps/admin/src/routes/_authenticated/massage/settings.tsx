import { useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Copy, ExternalLink, Loader2, Save, X } from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "@/components/admin-shell";
import { useConfirm } from "@/components/confirm-dialog";
import { LangField, parseAmount, PictureField, useTextLang } from "@/components/massage/parts";
import { MassageSettingsPageSkeleton } from "@/components/page-skeletons";
import { CardSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormField, InfoNote } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusChip } from "@/components/ui/status-chip";
import { emailError, normalizeEmail } from "@/lib/contacts";
import { formatDateTime } from "@/lib/format";
import {
  massageCatalogQuery,
  massageStaffQuery,
  massageStatusQuery,
  MASSAGE_SITE,
  useMassageAction,
} from "@/lib/massage/data";
import { LEAD_OPTIONS, type LText, type MassageSettings } from "@/lib/massage/logic";

export const Route = createFileRoute("/_authenticated/massage/settings")({
  head: () => ({ meta: [{ title: "Настройки массажа — Base40 Admin" }] }),
  pendingComponent: MassageSettingsPageSkeleton,
  component: MassageSettingsPage,
});

function MassageSettingsPage() {
  const { data: status, isLoading } = useQuery(massageStatusQuery);
  const { data: catalog } = useQuery(massageCatalogQuery);
  return (
    <AdminShell title="Настройки массажа">
      <div className="max-w-3xl space-y-4">
        <Connection />
        {isLoading || (status?.ready && !catalog) ? (
          <CardSkeleton rows={8} />
        ) : (
          status?.ready && catalog?.settings && <SettingsForm s={catalog.settings} />
        )}
      </div>
    </AdminShell>
  );
}

function Card({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border bg-background">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside}
      </div>
      <div className="space-y-4 p-4">{children}</div>
    </section>
  );
}

/** Связь с сайтом записи: ключ, который Worker хранит у себя секретом PORTAL_KEY. */
function Connection() {
  const { data: status, isLoading } = useQuery(massageStatusQuery);
  const { run, busy } = useMassageAction();
  const { confirm, confirmDialog } = useConfirm();
  const [key, setKey] = useState<string | null>(null);
  if (isLoading || !status) return <CardSkeleton rows={2} />;

  const create = async () => {
    if (status.has_key) {
      const ok = await confirm({
        title: "Создать новый ключ?",
        description:
          "Прежний ключ сразу перестанет действовать: сайт записи не сможет принимать записи, пока новый ключ не сохранят в Cloudflare.",
        confirmLabel: "Создать новый",
      });
      if (!ok) return;
    }
    const r = await run<string>("massage_worker_key_create", {});
    if (r) setKey(r.data);
  };
  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast.success("Скопировано"),
      () => toast.error("Не удалось скопировать — выделите текст вручную"),
    );

  return (
    <Card
      title="Сайт записи"
      aside={
        status.ready ? (
          <StatusChip tone="positive">Подключён</StatusChip>
        ) : (
          <StatusChip tone="warning">{status.has_key ? "Ждёт ключ" : "Не подключён"}</StatusChip>
        )
      }
    >
      <p className="text-sm">
        Клиенты записываются по прежней ссылке:{" "}
        <a
          href={MASSAGE_SITE}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-link underline-offset-2 hover:underline"
        >
          {MASSAGE_SITE.replace("https://", "")}
          <ExternalLink className="size-3.5" />
        </a>
      </p>
      {status.ready ? (
        <p className="text-sm text-muted-foreground">
          {status.seen_at && `Последнее обращение сайта: ${formatDateTime(status.seen_at)}. `}
          {status.events_open > 0
            ? `Писем и уведомлений в очереди: ${status.events_open} — уйдут в течение 10 минут.`
            : "Все письма и уведомления отправлены."}
        </p>
      ) : (
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Нажмите «Создать ключ» и скопируйте его.</li>
          <li>
            В Cloudflare откройте Workers & Pages → <b>booking-system</b> → Settings → Variables and
            Secrets → Add.
          </li>
          <li>
            Тип — Secret, имя — <b>PORTAL_KEY</b>, значение — скопированный ключ, затем Deploy.
          </li>
          <li>
            Откройте сайт записи: при первом обращении все данные прежней админки перейдут сюда.
          </li>
        </ol>
      )}
      {status.can_connect && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant={status.has_key ? "outline" : "default"}
            disabled={busy}
            onClick={() => void create()}
          >
            {busy && <Loader2 className="animate-spin" />}
            {status.has_key ? "Создать новый ключ" : "Создать ключ"}
          </Button>
          {status.key_at && (
            <span className="text-sm text-muted-foreground">
              Ключ создан {formatDateTime(status.key_at)}
              {status.key_by && ` · ${status.key_by}`}
            </span>
          )}
        </div>
      )}
      <Dialog open={!!key} onOpenChange={(o) => !o && setKey(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ключ для сайта записи</DialogTitle>
            <DialogDescription>
              Показывается один раз. Сохраните его в Cloudflare секретом PORTAL_KEY и никому не
              отправляйте: по нему доступны записи и контакты клиентов.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <code className="block rounded-md bg-muted p-3 text-sm break-all select-all">
              {key}
            </code>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setKey(null)}>
              Закрыть
            </Button>
            <Button onClick={() => key && void copy(key)}>
              <Copy />
              Скопировать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </Card>
  );
}

function SettingsForm({ s }: { s: MassageSettings }) {
  const { run, busy } = useMassageAction();
  const { data: staff = [] } = useQuery(massageStaffQuery);
  const [name, setName] = useState<LText>(s.brand_name);
  const [address, setAddress] = useState<LText>(s.brand_address);
  const [avatar, setAvatar] = useState(s.brand_avatar);
  const [banner, setBanner] = useState(s.brand_banner);
  const [phone, setPhone] = useState(s.phone ?? "");
  const [whatsapp, setWhatsapp] = useState(s.whatsapp ?? "");
  const [lead, setLead] = useState(String(s.min_lead_minutes));
  const [rooms, setRooms] = useState(String(s.rooms));
  const [payout, setPayout] = useState(String(s.payout_per_session));
  const [emails, setEmails] = useState(s.notify_emails);
  const [email, setEmail] = useState("");
  const { lang, switcher } = useTextLang([name, address]);
  const oldAdmins = staff.filter((u) => u.role === "admin" && u.email).map((u) => u.email!);

  const addEmail = (): string[] | null => {
    if (!email.trim()) return emails;
    if (emailError(email)) {
      toast.error("Проверьте почту получателя");
      return null;
    }
    const next = [...new Set([...emails, normalizeEmail(email)])];
    setEmails(next);
    setEmail("");
    return next;
  };

  const save = async () => {
    // Почту вписали, но «Добавить» не нажали — сохраняем и её.
    const list = addEmail();
    if (!list) return;
    const amount = parseAmount(payout);
    if (amount === null || Number.isNaN(amount)) return toast.error("Укажите ставку за сеанс");
    const n = Number(rooms);
    if (!Number.isInteger(n) || n < 1) return toast.error("Кабинетов — целое число от 1");
    await run(
      "massage_settings_save",
      {
        p: {
          brand_name: name,
          brand_address: address,
          brand_avatar: avatar,
          brand_banner: banner,
          phone,
          whatsapp,
          min_lead_minutes: Number(lead),
          rooms: n,
          payout_per_session: amount,
          notify_emails: list,
        },
      },
      "Настройки сохранены",
    );
  };

  const leads = LEAD_OPTIONS.some((o) => String(o.value) === lead)
    ? LEAD_OPTIONS
    : [...LEAD_OPTIONS, { value: Number(lead), label: `За ${lead} минут` }];

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Card title="Как студия выглядит на сайте записи" aside={switcher}>
        <LangField label="Название" lang={lang} value={name} onChange={setName} />
        <LangField label="Адрес" lang={lang} value={address} onChange={setAddress} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Телефон">
            <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </FormField>
          <FormField label="WhatsApp">
            <Input type="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
          </FormField>
        </div>
        <PictureField label="Логотип" value={avatar} onChange={setAvatar} round max={400} />
        <PictureField label="Обложка" value={banner} onChange={setBanner} max={1600} />
      </Card>
      <Card title="Правила записи">
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField
            label="Закрывать запись"
            tip="За сколько до начала время пропадает с сайта. Администратор записывает в любое."
          >
            <Select value={lead} onValueChange={setLead}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {leads.map((o) => (
                  <SelectItem key={o.value} value={String(o.value)}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField
            label="Кабинетов"
            tip="Сколько сеансов может идти одновременно. Один — запись к одному массажисту закрывает это время у всех."
          >
            <Input type="number" min={1} value={rooms} onChange={(e) => setRooms(e.target.value)} />
          </FormField>
          <FormField
            label="Массажисту за сеанс, ₾"
            tip="Общая ставка; своя — в карточке массажиста. Новая действует для сеансов, которые ещё впереди."
          >
            <Input inputMode="decimal" value={payout} onChange={(e) => setPayout(e.target.value)} />
          </FormField>
        </div>
      </Card>
      <Card title="Кому приходят письма о записях">
        <InfoNote>
          Новые записи, переносы и отмены. Массажисту письмо уходит на почту из его карточки.
          {oldAdmins.length > 0 &&
            ` Администраторы прежней админки получают их тоже: ${oldAdmins.join(", ")}.`}
        </InfoNote>
        {emails.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {emails.map((e) => (
              <li
                key={e}
                className="flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-3 text-sm"
              >
                {e}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  aria-label={`Убрать ${e}`}
                  onClick={() => setEmails(emails.filter((x) => x !== e))}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <Input
            type="email"
            aria-label="Почта получателя"
            placeholder="Почта получателя"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              addEmail();
            }}
          />
          <Button type="button" variant="outline" onClick={() => addEmail()}>
            Добавить
          </Button>
        </div>
      </Card>
      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Save />}
          Сохранить
        </Button>
      </div>
    </form>
  );
}
