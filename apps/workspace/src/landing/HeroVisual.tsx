import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion";
import { Check, Clock, X } from "lucide-react";
import type { PointerEvent } from "react";
import { MOCKUP } from "./content.ts";

// Decorative hero art (B-025): an extruded emblem on orbit rings with the three decisions around it.
// Hidden from screen readers; the same decisions are read out in the Workspace preview below.

const LAYERS = 9;
const CHIPS = {
  allow: { Icon: Check, color: "#22c55e", place: "left-0 top-[14%]", delay: 0 },
  approval: { Icon: Clock, color: "#f59e0b", place: "right-0 top-[44%]", delay: 1.3 },
  block: { Icon: X, color: "#ef4444", place: "left-[6%] bottom-[10%]", delay: 2.6 },
} as const;
const SPARKS = [
  [12, 30], [24, 8], [46, 3], [78, 12], [90, 28], [94, 68], [72, 90], [40, 96], [8, 62], [62, 22],
] as const;

export function HeroVisual() {
  const still = useReducedMotion() === true;
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const spring = { stiffness: 80, damping: 14 };
  const rotateY = useTransform(useSpring(x, spring), [-0.5, 0.5], [-44, -4]);
  const rotateX = useTransform(useSpring(y, spring), [-0.5, 0.5], [22, -4]);

  function follow(event: PointerEvent<HTMLDivElement>) {
    if (still) return;
    const box = event.currentTarget.getBoundingClientRect();
    x.set((event.clientX - box.left) / box.width - 0.5);
    y.set((event.clientY - box.top) / box.height - 0.5);
  }
  function rest() {
    x.set(0);
    y.set(0);
  }

  return (
    <motion.div
      aria-hidden="true"
      onPointerMove={follow}
      onPointerLeave={rest}
      initial={{ scale: 0.92 }}
      animate={{ scale: 1 }}
      transition={{ duration: 1.1, ease: "easeOut" }}
      className="relative mx-auto aspect-square w-full max-w-[640px]"
    >
      <div className="vl-pulse absolute inset-[14%] rounded-full bg-[radial-gradient(circle,rgba(226,232,240,0.34),transparent_68%)] blur-2xl" />

      <svg viewBox="0 0 600 600" className="absolute inset-0 h-full w-full overflow-visible" fill="none">
        <defs>
          <linearGradient id="vl-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.9" />
            <stop offset="0.5" stopColor="#94a3b8" stopOpacity="0.08" />
            <stop offset="1" stopColor="#e2e8f0" stopOpacity="0.6" />
          </linearGradient>
        </defs>
        <g className="vl-spin">
          <circle cx="300" cy="300" r="268" stroke="url(#vl-ring)" strokeWidth="1" />
          <circle cx="300" cy="32" r="5" fill="#fff" />
          <circle cx="300" cy="568" r="3" fill="#94a3b8" />
        </g>
        <g className="vl-spin-back">
          <circle cx="300" cy="300" r="226" stroke="rgba(203,213,225,0.35)" strokeDasharray="2 10" />
          <circle cx="526" cy="300" r="4" fill="#e2e8f0" />
        </g>
        <path d="M300 92 480 196V404L300 508 120 404V196Z" stroke="rgba(226,232,240,0.14)" />
        <ellipse cx="300" cy="545" rx="170" ry="26" stroke="rgba(226,232,240,0.28)" />
        <ellipse cx="300" cy="545" rx="112" ry="15" fill="rgba(226,232,240,0.1)" />
      </svg>

      {SPARKS.map(([left, top], i) => (
        <span
          key={`${left}-${top}`}
          className="vl-twinkle absolute h-1 w-1 rounded-full bg-white"
          style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${i * 0.4}s` }}
        />
      ))}

      <motion.div
        className="absolute inset-[17%]"
        animate={{ y: [0, -18, 0] }}
        transition={{ duration: 7, repeat: Infinity, ease: "easeInOut" }}
      >
        <div className="h-full w-full [perspective:1000px]">
          <motion.div className="relative h-full w-full [transform-style:preserve-3d]" style={{ rotateX, rotateY }}>
            {Array.from({ length: LAYERS }, (_, i) => {
              const depth = LAYERS - 1 - i;
              return (
                <img
                  key={depth}
                  src="/vantar-emblem.png"
                  alt=""
                  draggable={false}
                  className="absolute inset-0 h-full w-full select-none"
                  style={{
                    transform: `translateZ(${-depth * 4}px)`,
                    filter: depth === 0 ? "drop-shadow(0 0 22px rgba(226,232,240,0.45))" : `brightness(${0.62 - depth * 0.05})`,
                  }}
                />
              );
            })}
            <span className="vl-sheen absolute inset-0 [transform:translateZ(1px)]" />
          </motion.div>
        </div>
      </motion.div>

      {MOCKUP.results.map((result) => {
        const { Icon, color, place, delay } = CHIPS[result.kind];
        return (
          <motion.div
            key={result.kind}
            className={`absolute ${place} flex items-center gap-2 rounded-xl border border-white/15 bg-[#0d0d14]/80 px-3 py-2 shadow-[0_10px_40px_rgba(0,0,0,0.6)] backdrop-blur-md sm:gap-3 sm:px-4 sm:py-3`}
            initial={false}
            animate={{ y: [0, -10, 0] }}
            transition={{
              y: { duration: 5, repeat: Infinity, delay, ease: "easeInOut" },
            }}
          >
            <span className="grid h-7 w-7 place-items-center rounded-lg border" style={{ borderColor: color, color }}>
              <Icon className="h-4 w-4" />
            </span>
            <span className="leading-tight">
              <strong className="block text-[10px] tracking-wider sm:text-xs" style={{ color }}>{result.title}</strong>
              <span className="font-mono text-[10px] text-muted sm:text-xs">{result.detail}</span>
            </span>
          </motion.div>
        );
      })}
    </motion.div>
  );
}