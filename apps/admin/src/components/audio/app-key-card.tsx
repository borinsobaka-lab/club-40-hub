import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { AudioCard } from "@/components/audio/parts";
import { useConfirm } from "@/components/confirm-dialog";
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
import { StatusChip } from "@/components/ui/status-chip";
import { audioStatusQuery, useAudioAction } from "@/lib/audio/data";
import { formatDateTime } from "@/lib/format";

/** Ключ, с которым приложение записи обращается к сервису: вшивается при сборке. */
export function AppKeyCard() {
  const { data: status } = useQuery(audioStatusQuery);
  const { run, busy } = useAudioAction();
  const { confirm, confirmDialog } = useConfirm();
  const [key, setKey] = useState<string | null>(null);
  if (!status) return null;
  const create = async () => {
    if (status.has_key) {
      const ok = await confirm({
        title: "Создать новый ключ?",
        description:
          "Прежний сразу перестанет действовать: установленные приложения не смогут отправлять записи, пока новый ключ не впишут в них или не соберут новую версию.",
        confirmLabel: "Создать новый",
      });
      if (!ok) return;
    }
    const r = await run<string>("audio_app_key_create");
    if (r) setKey(r.data);
  };
  return (
    <AudioCard
      title="Ключ приложения"
      aside={
        <StatusChip tone={status.has_key ? "positive" : "warning"}>
          {status.has_key ? "Создан" : "Не создан"}
        </StatusChip>
      }
    >
      <p className="text-sm text-muted-foreground">
        По нему сервис узнаёт ваши приложения. Ключ вшивается при сборке; в уже установленном его
        можно поменять в настройках, раздел «Для настройщика».
      </p>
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
            Создан {formatDateTime(status.key_at)}
            {status.key_by && ` · ${status.key_by}`}
          </span>
        )}
      </div>
      <Dialog open={!!key} onOpenChange={(o) => !o && setKey(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ключ приложения записи</DialogTitle>
            <DialogDescription>
              Показывается один раз. Сохраните его в надёжном месте: он понадобится при сборке
              приложения.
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
            <Button
              onClick={() =>
                key &&
                void navigator.clipboard.writeText(key).then(
                  () => toast.success("Скопировано"),
                  () => toast.error("Не удалось скопировать — выделите текст вручную"),
                )
              }
            >
              <Copy />
              Скопировать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </AudioCard>
  );
}
