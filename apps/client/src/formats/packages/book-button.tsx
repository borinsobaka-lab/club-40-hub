import { useRef } from "react";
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
 * Половинки сами не «приседают» (scale-100 сильнее общего отклика из
 * styles.css) — иначе между ними расходится шов: нажимается вся кнопка.
 */
const HALF = cn(buttonVariants(), "scale-100");

/**
 * «Записаться» на главной (решение владельца 2026-12-29): основная часть — на
 * тренировки, стрелка справа раскрывает выбор — тренировка, массаж,
 * персональное. Ведёт на вкладки раздела «Запись» (/schedule?tab=…). Видна
 * всегда: записей нет — в пустом блоке, есть — под ними, того же размера.
 * Нажатие и поворот стрелки — медленнее общих (решение владельца 2026-12-29).
 */
export function BookButton() {
  const t = useT();
  const navigate = useNavigate();
  // После закрытия меню Radix возвращает фокус на стрелку, и она оставалась с
  // серой обводкой. Возвращаем только тому, кто открыл меню с клавиатуры.
  const byPointer = useRef(false);
  return (
    <div className="inline-flex transition-[scale] duration-300 ease-out has-[[data-pressed]]:scale-[0.97] motion-reduce:transition-none motion-reduce:has-[[data-pressed]]:scale-100">
      <Link to="/schedule" className={cn(HALF, "rounded-r-none pr-4")}>
        {t("Записаться")}
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t("Выбрать, куда записаться")}
          onPointerDown={() => {
            byPointer.current = true;
          }}
          onKeyDown={() => {
            byPointer.current = false;
          }}
          className={cn(
            HALF,
            "group rounded-l-none border-l border-primary-foreground/30 pl-3.5 pr-4",
          )}
        >
          <AltArrowDown
            weight="Linear"
            className="transition-[rotate] duration-[400ms] ease-in-out group-data-[state=open]:rotate-180 motion-reduce:transition-none [&_path]:stroke-[2.25]"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={8}
          collisionPadding={16}
          className="min-w-60 rounded-2xl p-1.5 duration-200"
          onCloseAutoFocus={(e) => {
            if (byPointer.current) e.preventDefault();
          }}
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
