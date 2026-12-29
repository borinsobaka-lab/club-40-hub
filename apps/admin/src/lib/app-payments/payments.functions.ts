import { createServerFn } from "@tanstack/react-start";

import { requireStaff } from "@/integrations/supabase/auth-middleware";
import { paymentsMode } from "./service.server";

/** Подключена ли оплата в приложении — подсказка у галочки в «Номенклатурах». */
export const getAppPaymentsMode = createServerFn({ method: "GET" })
  .middleware([requireStaff])
  .handler(async () => ({ mode: paymentsMode() }));
