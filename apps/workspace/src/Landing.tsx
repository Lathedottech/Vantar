import "@fontsource-variable/inter";
import { MotionConfig } from "framer-motion";
import "./landing/landing.css";
import { CtaBanner, Footer, VideoBlock } from "./landing/Closing.tsx";
import { Hero, Navbar } from "./landing/Hero.tsx";
import { ArchitectureAndFlow, Features, IntegrationsStrip } from "./landing/Sections.tsx";
import { Reveal } from "./landing/ui.tsx";
import { WorkspaceMockup } from "./landing/WorkspaceMockup.tsx";

// The public landing page (B-025). No data, no secrets and no backend calls. Copy lives in landing/content.ts.
export function Landing() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="vl min-h-screen overflow-x-clip bg-ink font-sans text-white antialiased">
        <Navbar />
        <main id="main" tabIndex={-1}>
          <Hero />
          <Reveal><WorkspaceMockup /></Reveal>
          <Reveal><Features /></Reveal>
          <Reveal><ArchitectureAndFlow /></Reveal>
          <Reveal><IntegrationsStrip /></Reveal>
          <Reveal><VideoBlock /></Reveal>
          <Reveal><CtaBanner /></Reveal>
        </main>
        <Footer />
      </div>
    </MotionConfig>
  );
}