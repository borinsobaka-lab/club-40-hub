import { Link, useNavigate } from "@tanstack/react-router";
import { AltArrowDown, DumbbellLargeMinimalistic, Leaf, UserHeart } from "@solar-icons/react";

import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { msg, useT } from "@/i18n";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { tab: undefined, label: msg("Тренировка"), Icon: DumbbellLargeMinimalistic },
  { tab: "massage", label: msg("Массаж"), Icon: Leaf },
  { tab: "personal", label: msg("Персональное занятие"), Icon: UserHeart },
] as const;

/**
 * «Записаться» на главной (решение владельца 2026-12-29): основная часть — на
 * тренировки, стрелка справа раскрывает выбор — тренировка, массаж,
 * персональное. Ведёт на вкладки раздела «Запись» (/schedule?tab=…). Видна
 * всегда: записей нет — в пустом блоке, есть — под ними, во всю ширину.
 */
export function BookButton({ className }: { className?: string }) {
  const t = useT();
  const navigate = useNavigate();
  return (
    <div className={cn("inline-flex", className)}>
      <Link to="/schedule" className={cn(buttonVariants(), "flex-1 rounded-r-none pr-4")}>
        {t("Записаться")}
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t("Выбрать, куда записаться")}
          className={cn(
            buttonVariants(),
            "group rounded-l-none border-l border-primary-foreground/30 pl-3.5 pr-4",
          )}
        >
          <AltArrowDown
            weight="Linear"
            className="transition-transform group-data-[state=open]:rotate-180"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={8}
          collisionPadding={16}
          className="min-w-60 rounded-2xl p-1.5"
        >
          {OPTIONS.map(({ tab, label, Icon }) => (
            <DropdownMenuItem
              key={label}
              onSelect={() => void navigate({ to: "/schedule", search: tab ? { tab } : {} })}
              className="min-h-12 gap-3 rounded-xl px-3 text-base [&>svg]:size-6"
            >
              <Icon className="text-primary" weight="BoldDuotone" />
              {t(label)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
