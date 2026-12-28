import { useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { googleCalendarUrl, outlookLiveUrl, downloadICS, type CalendarEvent } from "@/lib/calendar";
import { buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AppleCalendarIcon,
  GoogleCalendarIcon,
  IcsFileIcon,
  OutlookIcon,
} from "@/components/calendar-icons";

/** «Выберите календарь»: добавить тренировку или массаж в календарь телефона. */
export function CalendarPicker({
  event,
  open,
  onOpenChange,
}: {
  event: CalendarEvent | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const external = (url: string) => window.open(url, "_blank", "noopener,noreferrer");
  const options = event
    ? [
        {
          label: t("Google Календарь"),
          Icon: GoogleCalendarIcon,
          run: () => external(googleCalendarUrl(event)),
        },
        {
          label: t("Apple Календарь"),
          Icon: AppleCalendarIcon,
          run: () => downloadICS(event),
        },
        { label: "Outlook", Icon: OutlookIcon, run: () => external(outlookLiveUrl(event)) },
        {
          label: t("Другой (.ics файл)"),
          Icon: IcsFileIcon,
          run: () => downloadICS(event),
        },
      ]
    : [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm rounded-2xl">
        <DialogHeader>
          <DialogTitle>{t("Выберите календарь")}</DialogTitle>
        </DialogHeader>
        <div className="mt-2 flex flex-col gap-2">
          {options.map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => {
                opt.run();
                onOpenChange(false);
              }}
              className={cn(
                buttonVariants(),
                "relative w-full bg-muted px-4 text-foreground hover:bg-muted/80 [&_svg]:size-6",
              )}
            >
              <opt.Icon className="h-6 w-6 absolute left-4 top-1/2 -translate-y-1/2" />
              <span className="w-full text-center">{opt.label}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
