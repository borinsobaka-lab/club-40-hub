import { useState } from "react";
import { AltArrowRight, type ChatSquare } from "@solar-icons/react";

import { BottomDrawer } from "@/components/bottom-drawer";
import { useStudioNames } from "@/hooks/use-viewed-studio";
import type { StudioContact } from "@/lib/studio-selection";

/**
 * «Написать» / «Позвонить» в шапке главной (решение владельца 2026-12-28).
 * Контакт у выбранных студий один — ссылка открывается сразу; разные —
 * шторка «Куда написать?» / «Куда позвонить?» со студиями. Ссылок нет —
 * нет и кнопки.
 */
export function ContactAction({
  icon: Icon,
  label,
  question,
  contacts,
  className,
}: {
  icon: typeof ChatSquare;
  label: string;
  /** Заголовок шторки выбора. */
  question: string;
  contacts: StudioContact[];
  className: string;
}) {
  const [open, setOpen] = useState(false);
  const { joined } = useStudioNames();
  if (contacts.length === 0) return null;
  // Порядок — как в списке студий, а не по id.
  const options = [...contacts].sort((a, b) =>
    joined(a.studioIds).localeCompare(joined(b.studioIds)),
  );

  const content = (
    <>
      <Icon className="h-5 w-5 text-white" />
      <span className="text-[11px] font-semibold text-white/80">{label}</span>
    </>
  );
  if (contacts.length === 1) {
    return (
      <a href={contacts[0].url} target="_blank" rel="noopener noreferrer" className={className}>
        {content}
      </a>
    );
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {content}
      </button>
      <BottomDrawer open={open} onOpenChange={setOpen} title={question}>
        <ul className="space-y-3">
          {options.map((c) => (
            <li key={c.url}>
              <a
                href={c.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3 transition active:opacity-80"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15">
                  <Icon className="h-6 w-6 text-primary" weight="BoldDuotone" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold leading-snug">{joined(c.studioIds)}</span>
                  {contactPhone(c.url) && (
                    <span className="mt-0.5 block text-sm tabular-nums text-muted-foreground">
                      {contactPhone(c.url)}
                    </span>
                  )}
                </span>
                <AltArrowRight className="h-5 w-5 shrink-0 text-muted-foreground" />
              </a>
            </li>
          ))}
        </ul>
      </BottomDrawer>
    </>
  );
}

/** Номер из ссылки tel: или wa.me — чтобы было видно, куда звонят. */
function contactPhone(url: string): string | null {
  const m = /^(?:tel:|https?:\/\/wa\.me\/)\+?([\d\s()-]{6,})/i.exec(url);
  return m ? `+${m[1].replace(/\D/g, "")}` : null;
}
