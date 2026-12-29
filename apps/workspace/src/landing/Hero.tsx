import { ArrowUpRight, Play } from "lucide-react";
import { APP_HREF, GITHUB_URL, HERO, NAV_LINKS } from "./content.ts";
import { HeroVisual } from "./HeroVisual.tsx";
import { GitHubIcon, ICONS, OUTLINE, SOLID, Wordmark } from "./ui.tsx";

export function Navbar() {
  return (
    <header className="sticky top-0 z-40 border-b border-white/5 bg-ink/80 backdrop-blur">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-5 lg:px-10 py-3">
        <a href="#overview" aria-label="Vantar, back to top">
          <Wordmark />
        </a>
        <nav aria-label="Page sections" className="order-3 w-full md:order-none md:w-auto">
          <ul className="flex justify-center gap-6 text-sm text-muted">
            {NAV_LINKS.map((link, index) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  className={`border-b-2 pb-1 hover:text-white ${index === 0 ? "border-zinc-400 text-white" : "border-transparent"}`}
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex gap-2">
          <a href={GITHUB_URL} className={`${OUTLINE} !hidden sm:!inline-flex`} rel="noreferrer" target="_blank">
            <GitHubIcon /> GitHub
          </a>
          <a href={APP_HREF} className={SOLID}>
            Open the App <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </div>
    </header>
  );
}

export function Hero() {
  return (
    <section id="overview" aria-labelledby="hero-title" className="relative">
      <div aria-hidden="true" className="pointer-events-none absolute -top-24 right-[-10%] h-[620px] w-[620px] rounded-full bg-[radial-gradient(circle,rgba(203,213,225,0.38),transparent_65%)]" />
      <svg aria-hidden="true" viewBox="0 0 1200 560" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
        <defs>
          <linearGradient id="arc" x1="0" x2="1">
            <stop offset="0" stopColor="#a1a1aa" stopOpacity="0" />
            <stop offset="0.55" stopColor="#d4d4d8" />
            <stop offset="0.75" stopColor="#e5e7eb" />
            <stop offset="1" stopColor="#a1a1aa" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d="M0 540C420 560 820 430 1200 90" fill="none" stroke="url(#arc)" strokeWidth="2" />
        <path d="M0 540C420 560 820 430 1200 90" fill="none" stroke="url(#arc)" strokeWidth="14" opacity="0.12" />
      </svg>

      <div className="relative mx-auto grid max-w-[1440px] items-center gap-10 px-5 lg:px-10 py-16 lg:grid-cols-[1fr_1.1fr] lg:py-14">
        <div>
          <p className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-muted">
            <span className="h-2 w-2 rounded-full bg-zinc-400" aria-hidden="true" />
            {HERO.eyebrow[0]} <span aria-hidden="true">/</span> {HERO.eyebrow[1]}
          </p>
          <h1 id="hero-title" className="mt-6 text-4xl font-extrabold leading-[1.08] tracking-tight text-white sm:text-6xl xl:text-7xl">
            <span className="block">{HERO.titleTop}</span>
            <span className="block">
              {HERO.titleBottom}{" "}
              <span className="bg-gradient-to-b from-white via-slate-300 to-slate-500 bg-clip-text text-transparent">
                {HERO.titleAccent}
              </span>
            </span>
          </h1>
          <p className="mt-6 max-w-lg text-lg text-muted">{HERO.subtext}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#demo" className={SOLID}>
              <Play className="h-4 w-4 fill-current" aria-hidden="true" /> Try the Demo
            </a>
            <a href={GITHUB_URL} className={OUTLINE} rel="noreferrer" target="_blank">
              <GitHubIcon /> View on GitHub
            </a>
          </div>
          <ul className="mt-12 grid gap-6 sm:grid-cols-3">
            {HERO.features.map((feature) => {
              const Icon = ICONS[feature.icon];
              return (
                <li key={feature.title} className="flex gap-3">
                  <Icon className="h-6 w-6 shrink-0 text-zinc-300" aria-hidden="true" />
                  <span>
                    <strong className="block text-sm text-white">{feature.title}</strong>
                    <span className="text-sm text-muted">{feature.text}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <HeroVisual />
      </div>
    </section>
  );
}