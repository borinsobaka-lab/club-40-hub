import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { useRememberedState } from "@/hooks/use-remembered-state";
import { AdminShell } from "@/components/admin-shell";
import { AgreementList } from "@/components/audio/agreements";
import { PersonFilter } from "@/components/audio/parts";
import { AudioAgreementsPageSkeleton } from "@/components/page-skeletons";
import { CardSkeleton } from "@/components/skeletons";
import { TableToolbar } from "@/components/table-toolbar";
import { InfoNote } from "@/components/ui/form-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { audioAgreementsQuery } from "@/lib/audio/data";

export const Route = createFileRoute("/_authenticated/audio/agreements")({
  head: () => ({ meta: [{ title: "Договорённости — Аудиоаналитика — Base40 Admin" }] }),
  pendingComponent: AudioAgreementsPageSkeleton,
  component: AudioAgreementsPage,
});

function AudioAgreementsPage() {
  const [status, setStatus] = useState<"open" | "closed">("open");
  const [trainer, setTrainer] = useRememberedState<string | null>(
    "audio-agreements",
    "trainer",
    null,
  );
  const { data = [], isLoading } = useQuery(audioAgreementsQuery(status, trainer));
  return (
    <AdminShell title="Договорённости">
      <div className="max-w-4xl space-y-3">
        <TableToolbar>
          <SegmentedControl
            aria-label="Состояние"
            value={status}
            onChange={setStatus}
            options={[
              { value: "open", label: "Ждут проверки" },
              { value: "closed", label: "С итогом" },
            ]}
          />
          <PersonFilter value={trainer} onChange={setTrainer} />
        </TableToolbar>
        {isLoading ? (
          <CardSkeleton rows={5} />
        ) : data.length === 0 ? (
          <InfoNote variant="empty">
            {status === "open"
              ? "Договорённостей на проверке нет. Их записывают в разборе смены."
              : "Пока ни одна договорённость не проверена"}
          </InfoNote>
        ) : (
          <AgreementList items={data} showPerson />
        )}
      </div>
    </AdminShell>
  );
}
