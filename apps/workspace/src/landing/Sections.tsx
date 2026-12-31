import { ArrowRight, Bot } from "lucide-react";
import { ARCHITECTURE, FLOW, GOVERN, INTEGRATIONS } from "./content.ts";
import { BrandLogo, CARD, CARD_HOVER, Emblem, ICONS } from "./ui.tsx";

export function FeatureCard({ icon, title, text }: { icon: keyof typeof ICONS; title: string; text: string }) {
  const Icon = ICONS[icon];
  return (
    <li className={`${CARD} ${CARD_HOVER} p-6`}>
      <Icon className="h-8 w-8 text-zinc-300" aria-hidden="true" />
      <h3 className="mt-4 text-base font-bold text-white">{title}</h3>
      <p className="mt-2 text-sm text-muted">{text}</p>
    </li>
  );
}

export function Features() {
  return (
    <section id="features" aria-labelledby="govern-title" className="mx-auto max-w-[1440px] px-5 lg:px-10 py-16">
      <h2 id="govern-title" className="text-center text-3xl font-bold tracking-tight text-white sm:text-4xl">{GOVERN.title}</h2>
      <p className="mx-auto mt-4 max-w-2xl text-center text-muted">{GOVERN.subtext}</p>
      <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {GOVERN.cards.map((card) => (
          <FeatureCard key={card.title} {...card} />
        ))}
      </ul>
    </section>
  );
}

export function ArchitectureDiagram() {
  return (
    <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
      <div className={`${CARD} flex flex-col items-center gap-2 p-4 text-sm font-semibold text-white`}>
        <Bot className="h-7 w-7 text-zinc-300" aria-hidden="true" /> Agent
      </div>
      <ArrowRight className="h-5 w-5 rotate-90 text-zinc-300 sm:rotate-0" aria-label="sends requests to" />
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-zinc-400 bg-zinc-400/10 p-4 text-center text-sm font-semibold text-white shadow-[0_0_30px_rgba(203,213,225,0.35)]">
        <Emblem className="h-12 w-12" /> Vantar Authority Engine
      </div>
      <ul className="flex flex-col gap-2" aria-label="Systems behind Vantar">
        {ARCHITECTURE.targets.map((name) => (
          <li key={name} className="flex items-center gap-2">
            <ArrowRight className="h-4 w-4 text-zinc-300" aria-hidden="true" />
            <span className="flex w-36 items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-white">
              <BrandLogo name={name} className="h-4 w-4" /> {name}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StepFlow() {
  return (
    <ol className="mt-8 grid grid-cols-2 gap-6 xl:grid-cols-4 xl:gap-3">
      {FLOW.steps.map((step, i) => {
        const Icon = ICONS[step.icon];
        return (
          <li key={step.title} className="relative flex flex-col items-center text-center">
            <span className="grid h-14 w-14 place-items-center rounded-2xl border border-zinc-400/50 bg-zinc-400/15">
              <Icon className="h-6 w-6 text-zinc-200" aria-hidden="true" />
            </span>
            {i < FLOW.steps.length - 1 ? (
              <ArrowRight className="absolute top-5 -right-3 hidden h-4 w-4 text-zinc-300 xl:block" aria-hidden="true" />
            ) : null}
            <h3 className="mt-3 text-sm font-bold text-white">{step.title}</h3>
            <p className="mt-1 text-xs text-muted">{step.text}</p>
          </li>
        );
      })}
    </ol>
  );
}

export function ArchitectureAndFlow() {
  return (
    <div className="mx-auto grid max-w-[1440px] gap-10 px-5 lg:px-10 py-16 lg:grid-cols-2 lg:gap-0">
      <section id="architecture" aria-labelledby="architecture-title" className="lg:pr-10">
        <h2 id="architecture-title" className="text-2xl font-bold tracking-tight text-white">{ARCHITECTURE.title}</h2>
        <p className="mt-2 text-muted">{ARCHITECTURE.subtext}</p>
        <ArchitectureDiagram />
      </section>
      <section aria-labelledby="flow-title" className="lg:border-l lg:border-white/10 lg:pl-10">
        <h2 id="flow-title" className="text-2xl font-bold tracking-tight text-white">{FLOW.title}</h2>
        <p className="mt-2 text-muted">{FLOW.subtext}</p>
        <StepFlow />
      </section>
    </div>
  );
}

export function IntegrationsStrip() {
  return (
    <section id="technology" aria-labelledby="stack-title" className="mx-auto max-w-[1440px] px-5 lg:px-10 py-8">
      <div className={`${CARD} flex flex-col gap-5 p-6 lg:flex-row lg:items-center`}>
        <h2 id="stack-title" className="max-w-[11rem] text-base font-bold text-white lg:border-r lg:border-white/10 lg:pr-4">{INTEGRATIONS.title}</h2>
        <ul className="flex flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-4 text-sm font-semibold text-white">
          {INTEGRATIONS.names.map((name) => (
            <li key={name} className="flex items-center gap-2">
              <BrandLogo name={name} /> {name}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}