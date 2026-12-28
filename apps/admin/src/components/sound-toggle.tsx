import { Volume2, VolumeX } from "lucide-react";

import { playSound, setActionSounds, useActionSounds } from "@/lib/sounds";
import { cn } from "@/lib/utils";

/**
 * Звуки портала вкл / выкл (lib/sounds.ts) — кружок-динамик в низу рейки и в
 * «Меню» на телефоне. Настройка этого браузера; включили — сразу звучит пример.
 */
export function SoundToggle({ className }: { className?: string }) {
  const on = useActionSounds();
  const Icon = on ? Volume2 : VolumeX;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Звуки портала"
      title={on ? "Звуки включены — выключить" : "Звуки выключены — включить"}
      onClick={() => {
        setActionSounds(!on);
        if (!on) void playSound("send");
      }}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-white/70 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/40 [-webkit-tap-highlight-color:transparent]",
        className,
      )}
    >
      <Icon aria-hidden className="size-4" />
    </button>
  );
}
