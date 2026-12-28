import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute, useBlocker } from "@tanstack/react-router";

import { AdminShell } from "@/components/admin-shell";
import { useConfirm } from "@/components/confirm-dialog";
import {
  ClubPickerSkeleton,
  WorkdayEditorSkeleton,
  WorkdaySettingsPageSkeleton,
} from "@/components/page-skeletons";
import { TableToolbar } from "@/components/table-toolbar";
import { InfoNote } from "@/components/ui/form-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { WorkdayEditor } from "@/components/workday/workday-editor";
import { setActiveStudioId, useActiveStudioId } from "@/hooks/use-active-studio";
import { useWorkdayManagedStudios } from "@/lib/workday/data";
import { DISCARD } from "@/lib/workday/logic";

export const Route = createFileRoute("/_authenticated/workday-settings")({
  head: () => ({ meta: [{ title: "Рабочий день — Base40 Admin" }] }),
  pendingComponent: WorkdaySettingsPageSkeleton,
  component: WorkdaySettingsPage,
});

/**
 * «Управление» → «Клубы» → «Рабочий день» (решение владельца 2026-12-28):
 * порядок рабочего дня администратора. У каждого клуба свои блоки и пункты —
 * помещения разные, поэтому сначала выбирают клуб. Отмечают пункты в окне
 * «Рабочий день» из шапки (workday-panel.tsx).
 */
function WorkdaySettingsPage() {
  const { studios, isPending } = useWorkdayManagedStudios();
  const activeId = useActiveStudioId();
  // Клуб страницы и клуб шапки — один выбор. Своё состояние нужно, чтобы
  // смена клуба в шапке не закрыла форму с несохранёнными правками.
  const [pickedId, setPickedId] = useState<string | null>(activeId);
  const studio = studios.find((s) => s.id === pickedId) ?? studios[0] ?? null;
  const { confirm, confirmDialog } = useConfirm();

  // Формы с несохранёнными правками: смена клуба и уход со страницы
  // переспрашивают.
  const dirty = useRef(new Set<string>());
  const onDirty = useCallback((id: string, value: boolean) => {
    if (value) dirty.current.add(id);
    else dirty.current.delete(id);
  }, []);
  const canLeave = useCallback(
    async () => dirty.current.size === 0 || (await confirm(DISCARD)),
    [confirm],
  );
  useEffect(() => {
    if (!activeId) return;
    let actual = true;
    void canLeave().then((ok) => {
      if (ok && actual) setPickedId(activeId);
    });
    return () => {
      actual = false;
    };
  }, [activeId, canLeave]);
  useBlocker({
    shouldBlockFn: async () => !(await canLeave()),
    enableBeforeUnload: () => dirty.current.size > 0,
  });

  return (
    <AdminShell title="Рабочий день">
      <div className="mx-auto max-w-5xl space-y-4">
        {isPending ? (
          <>
            <ClubPickerSkeleton />
            <WorkdayEditorSkeleton />
          </>
        ) : !studio ? (
          <InfoNote variant="empty">Рабочий день клубов настраивает руководство.</InfoNote>
        ) : (
          <>
            <TableToolbar>
              <SegmentedControl
                aria-label="Клуб"
                className="toolbar-full max-w-full overflow-x-auto"
                value={studio.id}
                options={studios.map((s) => ({ value: s.id, label: s.name }))}
                onChange={(id) => {
                  if (id !== studio.id)
                    void canLeave().then((ok) => {
                      if (!ok) return;
                      setPickedId(id);
                      setActiveStudioId(id);
                    });
                }}
              />
              <span className="text-sm text-muted-foreground">У каждого клуба свои пункты</span>
            </TableToolbar>
            {/* key: формы и правки — своего клуба. */}
            <WorkdayEditor
              key={studio.id}
              studio={studio}
              sources={studios.filter((s) => s.id !== studio.id)}
              dirty={dirty.current}
              onDirty={onDirty}
            />
          </>
        )}
      </div>
      {confirmDialog}
    </AdminShell>
  );
}
