import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useConfirm } from "@/components/confirm-dialog";
import { useStaffProfile } from "@/hooks/use-staff-profile";
import { supabase } from "@/integrations/supabase/client";
import { useStorageUrl } from "@/lib/storage";

/** Кто вошёл и выход с подтверждением — рейка (RailAccount) и меню телефона. */
export function useAccountSignOut() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  const { data: profile } = useStaffProfile();
  const src = useStorageUrl("avatars", profile?.avatarUrl);
  const name = profile?.displayName ?? "";

  const signOut = async () => {
    const ok = await confirm({
      title: "Выйти из админки?",
      description: name
        ? `${name}: чтобы войти снова, понадобится код из письма.`
        : "Чтобы войти снова, понадобится код из письма.",
      confirmLabel: "Выйти",
      destructive: false,
    });
    if (!ok) return;
    // scope local: учётная запись у сотрудника-клиента общая с клиентским
    // приложением, глобальный выход (по умолчанию) выкинул бы и оттуда.
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) {
      toast.error(error.message);
      return;
    }
    // Кэш запросов — данные прошлого сотрудника; следующему он не нужен.
    queryClient.clear();
    toast.success("Вы вышли из аккаунта");
    navigate({ to: "/auth" });
  };

  return { name, src, signOut, confirmDialog };
}
