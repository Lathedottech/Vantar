import { motion } from "framer-motion";
import { BarChart3, Layers, Radar, Search, Shield, ShieldCheck, Zap, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

// Small shared pieces of the landing page (B-025).

export const ICONS = {
  shield: Shield,
  layers: Layers,
  chart: BarChart3,
  bolt: Zap,
  radar: Radar,
  check: ShieldCheck,
  search: Search,
} satisfies Record<string, LucideIcon>;

export const CARD =
  "rounded-2xl border border-white/10 bg-white/[0.03] shadow-[inset_0_0_40px_rgba(203,213,225,0.07)] transition duration-300";
export const CARD_HOVER = "hover:-translate-y-1 hover:border-zinc-400/70";

const BUTTON = "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition";
export const SOLID = `${BUTTON} bg-white !text-black hover:bg-zinc-200`;
export const OUTLINE = `${BUTTON} border border-white/20 text-white hover:border-zinc-300 hover:bg-zinc-400/10`;

export function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.6, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

export function Emblem({ className }: { className?: string }) {
  return <img src="/vantar-emblem.png" alt="" width={640} height={640} className={className} />;
}

export function Wordmark({ caption }: { caption?: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <Emblem className="h-9 w-9" />
      <span className="flex flex-col leading-tight">
        <span className="text-sm font-bold tracking-[0.35em] text-white">VANTAR</span>
        {caption === undefined ? null : <span className="text-[11px] text-muted">{caption}</span>}
      </span>
    </span>
  );
}

export function GitHubIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38v-1.49c-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

export function BrandLogo({ name, className = "h-5 w-5" }: { name: string; className?: string }) {
  const svg = { viewBox: "0 0 24 24", className, "aria-hidden": true } as const;
  switch (name) {
    case "aws":
      return (
        <svg {...svg}>
          <text x="12" y="13" textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff">aws</text>
          <path d="M3 16c5 3.5 12 3.5 17 .5" fill="none" stroke="#ff9900" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case "Microsoft":
      return (
        <svg {...svg}>
          <path fill="#f25022" d="M3 3h8.5v8.5H3z" />
          <path fill="#7fba00" d="M12.5 3H21v8.5h-8.5z" />
          <path fill="#00a4ef" d="M3 12.5h8.5V21H3z" />
          <path fill="#ffb900" d="M12.5 12.5H21V21h-8.5z" />
        </svg>
      );
    case "Entra ID":
      return (
        <svg {...svg}>
          <path fill="#2899f5" d="M12 2 22 12 12 22 2 12Z" />
          <path fill="#9bd4ff" d="M12 7l5 5-5 5-5-5Z" />
        </svg>
      );
    case "Intune":
      return (
        <svg {...svg} fill="none" stroke="#38bdf8" strokeWidth="1.8">
          <rect x="3" y="4" width="18" height="12" rx="1.5" />
          <path d="M9 20h6M12 16v4" />
        </svg>
      );
    case "GitHub":
      return <GitHubIcon className={className} />;
    case "docker":
      return (
        <svg {...svg} fill="#2496ed">
          <path d="M4 10h3v3H4zM8 10h3v3H8zM12 10h3v3h-3zM8 6h3v3H8zM12 6h3v3h-3zM2 14h18c0 4-3 6-8 6s-9-2-10-6Zm17-4c2-1 3 0 3.5.5-.5 1.5-2 2-3.5 1.5Z" />
        </svg>
      );
    default:
      return (
        <svg {...svg} fill="none" stroke="#d4d4d8" strokeWidth="1.8">
          <circle cx="5" cy="12" r="2.5" />
          <circle cx="18" cy="5" r="2.5" />
          <circle cx="18" cy="19" r="2.5" />
          <path d="M7.3 10.8 15.7 6.2M7.3 13.2l8.4 4.6" />
        </svg>
      );
  }
}