import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";

/** Выход из аккаунта — кнопка окна «Мой аккаунт» (components/account-dialog.tsx). */
export function useAccountSignOut() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  /** Выйти без вопроса; false — не вышло. */
  const signOut = async (): Promise<boolean> => {
    // scope local: учётная запись у сотрудника-клиента общая с клиентским
    // приложением, глобальный выход (по умолчанию) выкинул бы и оттуда.
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) {
      toast.error(error.message);
      return false;
    }
    // Кэш запросов — данные прошлого сотрудника; следующему он не нужен.
    queryClient.clear();
    toast.success("Вы вышли из аккаунта");
    void navigate({ to: "/auth" });
    return true;
  };

  return { signOut };
}
