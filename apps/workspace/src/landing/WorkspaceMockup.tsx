import { motion, useInView, useReducedMotion } from "framer-motion";
import {
  AlertTriangle, Bell, Bot, Check, ChevronRight, Clock, Copy, FileText, LayoutGrid,
  MoreHorizontal, Send, ShieldCheck, UserCheck, X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MOCKUP } from "./content.ts";
import { BrandLogo, Emblem, Wordmark } from "./ui.tsx";

// An illustration of the Workspace with sample data. Nothing here calls a backend,
// so its controls are drawn as plain elements, not as buttons that would do nothing.

const NAV_ICONS = [LayoutGrid, Bot, ShieldCheck, UserCheck, FileText];
const TOTAL = MOCKUP.chat.reduce((sum, line) => sum + line.text.length, 0);

const RESULT_STYLE = {
  allow: { Icon: Check, color: "text-[#22c55e]", ring: "#22c55e" },
  approval: { Icon: Clock, color: "text-[#f59e0b]", ring: "#f59e0b" },
  block: { Icon: X, color: "text-[#ef4444]", ring: "#ef4444" },
} as const;

function useTyping(active: boolean, instant: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!active || instant) return;
    const id = window.setInterval(() => setCount((n) => Math.min(n + 2, TOTAL)), 45);
    return () => window.clearInterval(id);
  }, [active, instant]);
  return instant ? TOTAL : count;
}

function Chat() {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref, { once: true, amount: 0.4 });
  const count = useTyping(visible, useReducedMotion() === true);
  let used = 0;
  return (
    <div ref={ref} className="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-center justify-between text-sm font-semibold text-white">
        <span className="flex items-center gap-2">
          <Bot className="h-5 w-5 text-zinc-300" aria-hidden="true" /> OpenClaw Support Agent
        </span>
        <MoreHorizontal className="h-4 w-4 text-muted" aria-hidden="true" />
      </div>
      <div className="flex min-h-[96px] flex-col gap-2 text-sm">
        {MOCKUP.chat.map((line) => {
          const shown = line.text.slice(0, Math.max(0, count - used));
          used += line.text.length;
          return shown === "" ? null : (
            <p key={line.who} className="rounded-lg bg-white/5 px-3 py-2 text-white/90">
              <span className="font-mono text-xs text-zinc-200">[{line.who}]</span> {shown}
            </p>
          );
        })}
      </div>
      <motion.div
        initial={false}
        animate={{ opacity: count >= TOTAL ? 1 : 0, y: count >= TOTAL ? 0 : 8 }}
        className="rounded-lg border border-red-500/40 bg-red-500/10 p-3"
      >
        <p className="flex gap-2 text-sm font-medium text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" /> {MOCKUP.alert}
        </p>
        <div className="mt-2 flex items-start justify-between gap-2 rounded-md bg-black/50 p-2">
          <pre className="m-0 overflow-x-auto font-mono text-xs text-red-200">{MOCKUP.code}</pre>
          <Copy className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        </div>
      </motion.div>
      <div aria-hidden="true" className="mt-auto flex items-center justify-between rounded-lg border border-white/10 px-3 py-2 text-sm text-muted">
        Type a message… <Send className="h-4 w-4 text-zinc-300" />
      </div>
    </div>
  );
}

const LINKS = ["M150 34V52H50V74", "M150 34V74", "M150 34V52H250V74"];

function Engine() {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-white">
        <Emblem className="h-6 w-6" /> Vantar Authority Engine
      </p>
      <div className="mt-4 flex justify-center">
        <span className="flex items-center gap-2 rounded-lg border border-zinc-400/60 bg-zinc-400/10 px-3 py-1.5 text-xs font-semibold text-white">
          <Bot className="h-4 w-4" aria-hidden="true" /> Support Agent
        </span>
      </div>
      <svg viewBox="0 28 300 52" className="block w-full" aria-hidden="true">
        {LINKS.map((d, i) => (
          <g key={d} fill="none">
            <path d={d} stroke="rgba(255,255,255,0.18)" strokeWidth="1.5" />
            <motion.path
              d={d}
              stroke="#d4d4d8"
              strokeWidth="2.5"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray="14 100"
              animate={{ strokeDashoffset: [14, -100] }}
              transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.8, ease: "linear" }}
            />
          </g>
        ))}
      </svg>
      <ul className="grid grid-cols-3 gap-2 text-center text-xs text-white">
        {["Entra ID", "Intune", "aws"].map((name) => (
          <li key={name} className="flex flex-col items-center gap-1 rounded-lg border border-white/10 py-2">
            <BrandLogo name={name} /> {name}
          </li>
        ))}
      </ul>
      <ul className="mt-3 flex flex-col gap-2">
        {MOCKUP.results.map((result, i) => {
          const { Icon, color, ring } = RESULT_STYLE[result.kind];
          return (
            <motion.li
              key={result.kind}
              className="flex items-center gap-3 rounded-lg border bg-black/30 px-3 py-2"
              animate={{ borderColor: ["rgba(255,255,255,0.1)", ring, "rgba(255,255,255,0.1)"] }}
              transition={{ duration: 1.4, repeat: Infinity, repeatDelay: 2.2, delay: i * 1.2 }}
            >
              <Icon className={`h-5 w-5 ${color}`} aria-hidden="true" />
              <span className="flex-1">
                <strong className={`block text-xs ${color}`}>{result.title}</strong>
                <span className="font-mono text-xs text-muted">{result.detail}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-muted" aria-hidden="true" />
            </motion.li>
          );
        })}
      </ul>
    </div>
  );
}

export function WorkspaceMockup() {
  return (
    <section id="demo" aria-labelledby="demo-title" className="relative mx-auto max-w-[1440px] px-5 lg:px-10 py-12">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-10 top-10 bottom-10 rounded-full bg-zinc-400/15 blur-3xl" />
      <figure className="relative overflow-hidden rounded-2xl border border-zinc-400/40 bg-[#0a0a12] shadow-[0_0_80px_rgba(203,213,225,0.25)]">
        <div className="grid md:grid-cols-[200px_1fr]">
          <aside aria-label="Sample sidebar" className="border-b border-white/10 p-4 md:border-r md:border-b-0">
            <Wordmark caption="Workspace" />
            <ul className="mt-5 flex flex-wrap gap-1 text-sm md:flex-col">
              {MOCKUP.nav.map((label, i) => {
                const Icon = NAV_ICONS[i] ?? LayoutGrid;
                return (
                  <li key={label} className={`flex items-center gap-2 rounded-lg px-3 py-2 ${i === 0 ? "bg-zinc-200 text-black" : "text-muted"}`}>
                    <Icon className="h-4 w-4" aria-hidden="true" /> {label}
                    {label === "Approvals" ? <span className="ml-auto rounded-full bg-black px-1.5 text-xs text-white">1</span> : null}
                  </li>
                );
              })}
            </ul>
          </aside>
          <div className="min-w-0 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="demo-title" className="text-lg font-bold text-white">{MOCKUP.title}</h2>
              <div aria-hidden="true" className="flex items-center gap-3 text-xs">
                <span className="rounded-full border border-green-500/40 bg-green-500/10 px-2.5 py-1 text-[#22c55e]">● Preview</span>
                <span className="rounded-lg bg-white px-3 py-1.5 font-semibold text-black">+ New Agent</span>
                <span className="relative">
                  <Bell className="h-5 w-5 text-muted" />
                  <span className="absolute -top-0.5 right-0 h-2 w-2 rounded-full bg-[#ef4444]" />
                </span>
                <span className="grid h-7 w-7 place-items-center rounded-full bg-zinc-200 font-bold text-black">A</span>
              </div>
            </div>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <Chat />
              <Engine />
            </div>
          </div>
        </div>
        <figcaption className="border-t border-white/10 px-4 py-2 text-center text-xs text-muted">{MOCKUP.note}</figcaption>
      </figure>
    </section>
  );
}