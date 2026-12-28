import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { SoundToggle } from "@/components/sound-toggle";
import { RailVersion } from "@/components/rail-version";
import { useAccountSignOut } from "@/hooks/use-account-sign-out";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Аватарка вошедшего (или инициалы) на тёмном фоне. */
export function AccountAvatar({
  name,
  src,
  className,
}: {
  name: string;
  src: string | null | undefined;
  className?: string;
}) {
  return (
    <Avatar className={cn("ring-2 ring-white/20", className)}>
      {src && <AvatarImage src={src} alt={name} className="object-cover" />}
      <AvatarFallback className="bg-white/15 font-semibold text-white">
        {initials(name, "?")}
      </AvatarFallback>
    </Avatar>
  );
}

/**
 * Последний пункт рейки, под «Клубами»: аватарка сотрудника и «Выход» под ней — по
 * аватарке видно, кто вошёл, имя — во всплывающей подсказке и в
 * подтверждении. Аватарку ставит владелец в «Доступах». Ниже — выключатель
 * звуков (SoundToggle) и версия
 * админки (RailVersion).
 */
export function RailAccount() {
  const { name, src, signOut, confirmDialog } = useAccountSignOut();

  return (
    <>
      <button
        type="button"
        onClick={signOut}
        title={name ? `${name} — выйти` : "Выйти"}
        aria-label={name ? `Выйти (${name})` : "Выйти"}
        className="group/rail flex w-full flex-col items-center gap-1 rounded-lg py-2 outline-none focus-visible:ring-2 focus-visible:ring-white/40"
      >
        <AccountAvatar
          name={name}
          src={src}
          className="size-8 text-[11px] transition group-hover/rail:ring-white/50"
        />
        <span className="text-[11px] leading-tight font-medium text-white/70 group-hover/rail:text-white">
          Выход
        </span>
      </button>
      <SoundToggle className="size-7" />
      <RailVersion />
      {confirmDialog}
    </>
  );
}
