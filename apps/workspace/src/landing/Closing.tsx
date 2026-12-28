import { ArrowUpRight, Check, Play, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { APP_HREF, CTA, FOOTER, GITHUB_URL, PROJECT } from "./content.ts";
import { Emblem, GitHubIcon, OUTLINE, SOLID, Wordmark } from "./ui.tsx";

function VideoModal({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      // The close button is the only control, so Tab stays on it.
      if (event.key === "Tab") event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label="Project video" className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-5">
      <div className="w-full max-w-3xl rounded-2xl border border-zinc-400/50 bg-[#0a0a12] p-4">
        <div className="flex justify-end">
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close video" className="cursor-pointer rounded-lg !p-1">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-2 grid aspect-video place-items-center rounded-xl border border-dashed border-white/20 text-muted">
          The demo video is not published yet.
        </div>
      </div>
    </div>
  );
}

export function VideoBlock() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);
  return (
    <section id="hackathon" aria-labelledby="project-title" className="mx-auto grid max-w-[1440px] items-center gap-10 px-5 lg:px-10 py-16 lg:grid-cols-2">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open the project video"
        className="relative grid aspect-video w-full cursor-pointer place-items-center overflow-hidden rounded-2xl !border !border-zinc-400/50 !bg-[#0a0a12] shadow-[0_0_60px_rgba(203,213,225,0.25)]"
      >
        <span aria-hidden="true" className="absolute inset-x-[12%] top-[14%] bottom-[20%] grid place-items-center rounded-t-xl border border-white/20 bg-gradient-to-br from-[#1c1c22] to-black [transform:perspective(900px)_rotateX(8deg)_rotateY(-10deg)]">
          <Emblem className="h-20 w-20 opacity-60" />
        </span>
        <span aria-hidden="true" className="relative grid h-16 w-16 place-items-center rounded-full bg-white text-black">
          <Play className="h-6 w-6 fill-current" />
        </span>
        <span className="absolute right-3 bottom-3 rounded-md bg-black/80 px-2 py-1 text-xs text-white">▶ {PROJECT.videoBadge}</span>
      </button>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-300">{PROJECT.label}</p>
        <h2 id="project-title" className="mt-3 text-3xl font-bold tracking-tight text-white">{PROJECT.title}</h2>
        <p className="mt-4 text-muted">{PROJECT.text}</p>
        <p className="mt-3 text-sm text-muted">{PROJECT.status}</p>
        <ul className="mt-6 flex flex-col gap-3 text-sm text-white">
          {PROJECT.badges.map((badge) => (
            <li key={badge} className="flex items-center gap-3">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-zinc-200 text-black">
                <Check className="h-4 w-4" aria-hidden="true" />
              </span>
              {badge}
            </li>
          ))}
        </ul>
      </div>
      {open ? <VideoModal onClose={close} /> : null}
    </section>
  );
}

export function CtaBanner() {
  return (
    <section aria-labelledby="cta-title" className="mx-auto max-w-[1440px] px-5 lg:px-10 py-10">
      <div className="flex flex-col gap-6 rounded-2xl border border-zinc-400/50 bg-gradient-to-r from-zinc-400/25 via-white/[0.03] to-zinc-400/20 p-6 shadow-[0_0_50px_rgba(203,213,225,0.2)] lg:flex-row lg:items-center">
        <div className="lg:border-r lg:border-white/15 lg:pr-6">
          <Wordmark />
        </div>
        <div className="flex-1">
          <h2 id="cta-title" className="text-lg font-bold text-white">{CTA.title}</h2>
          <p className="mt-1 text-sm text-muted">{CTA.subtext}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <a href={APP_HREF} className={SOLID}>
            Open the App <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
          <a href={GITHUB_URL} className={OUTLINE} rel="noreferrer" target="_blank">
            <GitHubIcon /> View GitHub
          </a>
        </div>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="mt-10 border-t border-white/10">
      <div className="mx-auto grid max-w-[1440px] gap-10 px-5 lg:px-10 py-12 md:grid-cols-[1.4fr_2fr_1fr]">
        <div>
          <Wordmark />
          <p className="mt-3 text-sm text-muted">{FOOTER.tagline}</p>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-3 gap-4 text-sm">
          {FOOTER.columns.map((column) => (
            <div key={column.title}>
              <h2 className="text-sm font-bold text-white">{column.title}</h2>
              <ul className="mt-3 flex flex-col gap-2 text-muted">
                {column.links.map(([label, href]) => (
                  <li key={label}>
                    <a href={href} className="hover:text-white">{label}</a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="md:text-right">
          <a href={GITHUB_URL} aria-label="Vantar on GitHub" rel="noreferrer" target="_blank" className="inline-block">
            <GitHubIcon className="h-5 w-5" />
          </a>
          <p className="mt-3 text-xs text-muted">{FOOTER.legal}</p>
        </div>
      </div>
    </footer>
  );
}