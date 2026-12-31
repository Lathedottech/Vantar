import { defineFunction } from "@aws-amplify/backend";

// One Lambda per execution adapter (B-011), each with its own role. They share the placeholder handler
// until B-033 and B-034 point each one at its adapter under services/execution-adapters/.
// Names follow the registrations in docs/03-microsoft/permissions-matrix.md and the KB decision D-037.

const common = { entry: "./handler.ts", runtime: 22, timeoutSeconds: 15, memoryMB: 256 } as const;

export const adapterEntraRead = defineFunction({ name: "vantar-adapter-entra-read", ...common });
export const adapterIntuneRead = defineFunction({ name: "vantar-adapter-intune-read", ...common });
export const adapterIntuneWipe = defineFunction({ name: "vantar-adapter-intune-wipe", ...common });
export const adapterKnowledgeBase = defineFunction({ name: "vantar-adapter-kb", ...common });
