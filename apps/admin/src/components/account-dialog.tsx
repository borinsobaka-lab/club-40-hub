/**
 * «Мой аккаунт» — по нажатию на свою аватарку (рейка и меню телефона;
 * 2026-12-28, из портала LadyFitPro): аватарка с заменой, сведения о себе (как
 * в карточке сотрудника) и выход. ФИО, должность и почту меняет администратор
 * в «Пользователях и ролях».
 */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Loader2, LogOut, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { StaffAvatar } from "@/components/employee-photo";
import { PersonDetails } from "@/components/people/person-card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccountSignOut } from "@/hooks/use-account-sign-out";
import { staffProfileQuery, useStaffProfile } from "@/hooks/use-staff-profile";
import { updateMyAvatar } from "@/lib/access.functions";
import { USER_TYPE_LABEL } from "@/lib/access/logic";
import { usePersonCard } from "@/lib/people";
import { squareImage, uploadToStorage } from "@/lib/storage";

export default function AccountDialog({ onClose }: { onClose: () => void }) {
  const { data: profile } = useStaffProfile();
  const { data: card, isLoading } = usePersonCard(profile?.id ?? null);
  const { signOut } = useAccountSignOut();
  const [leaving, setLeaving] = useState(false);
  const name = profile?.displayName || "Сотрудник";
  const sub = [card?.position_name, card?.user_type ? USER_TYPE_LABEL[card.user_type] : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 p-0 sm:max-w-md">
        <DialogDescription className="sr-only">Мой аккаунт</DialogDescription>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col items-center gap-3 border-b bg-muted/40 px-6 pt-8 pb-5 text-center">
            <AvatarEditor userId={profile?.id} value={profile?.avatarUrl ?? null} name={name} />
            <div className="min-w-0">
              <DialogTitle className="text-lg font-semibold break-words">{name}</DialogTitle>
              {sub && <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p>}
            </div>
          </div>
          {card ? (
            <PersonDetails card={card} />
          ) : (
            isLoading && (
              <div className="space-y-3 px-6 py-5">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-20 w-full" />
              </div>
            )
          )}
        </div>
        <DialogFooter className="border-t px-4 py-3 sm:px-6">
          <Button
            disabled={leaving}
            onClick={() => {
              setLeaving(true);
              void signOut().then((ok) => (ok ? onClose() : setLeaving(false)));
            }}
          >
            {leaving ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
            Выйти
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Аватарка и «Сменить фото» / «Удалить»: сохраняется сразу. */
function AvatarEditor({
  userId,
  value,
  name,
}: {
  userId: string | undefined;
  value: string | null;
  name: string;
}) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const save = async (file: File | null) => {
    if (!userId) return;
    setBusy(true);
    try {
      const path = file
        ? await uploadToStorage("avatars", "staff", await squareImage(file, 512))
        : null;
      await updateMyAvatar({ data: { avatar_url: path } });
      qc.setQueryData(staffProfileQuery.queryKey, (p) => p && { ...p, avatarUrl: path });
      // Карточка и короткие имена — с новой аватаркой у меня сразу.
      for (const key of ["staff-profile", "person_card", "people_short"])
        void qc.invalidateQueries({ queryKey: [key] });
      toast.success(path ? "Фото обновлено" : "Фото удалено");
    } catch (e) {
      toast.error("Не удалось сменить фото", { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-center gap-3">
      <button
        type="button"
        aria-label="Сменить фото"
        title="Сменить фото"
        disabled={busy}
        onClick={() => input.current?.click()}
        className="relative cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <StaffAvatar value={value} name={name} className="size-24 text-3xl" />
        {busy && (
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 text-white">
            <Loader2 className="size-6 animate-spin" />
          </span>
        )}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void save(file);
        }}
      />
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={busy || !userId}
          onClick={() => input.current?.click()}
        >
          <ImagePlus className="size-4" /> {value ? "Сменить фото" : "Добавить фото"}
        </Button>
        {value && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void save(null)}>
            <Trash2 className="size-4" /> Удалить
          </Button>
        )}
      </div>
    </div>
  );
}
