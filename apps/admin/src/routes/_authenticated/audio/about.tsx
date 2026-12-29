import { createFileRoute } from "@tanstack/react-router";

import { AdminShell } from "@/components/admin-shell";
import { RecorderGuide } from "@/components/audio/guide";
import { AudioAboutPageSkeleton } from "@/components/page-skeletons";

export const Route = createFileRoute("/_authenticated/audio/about")({
  head: () => ({ meta: [{ title: "О приложении — Аудиоаналитика — Base40 Admin" }] }),
  pendingComponent: AudioAboutPageSkeleton,
  component: AudioAboutPage,
});

function AudioAboutPage() {
  return (
    <AdminShell title="О приложении">
      <RecorderGuide />
    </AdminShell>
  );
}
