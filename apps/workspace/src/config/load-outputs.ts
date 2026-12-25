// Loads amplify_outputs.json if it exists (B-016).
// Amplify writes this file at the repository root during the backend build. It is not in git, so a local
// or CI build has no file. A glob returns an empty object in that case, and the build still passes.
// The path is four levels up: src/config, src, apps/workspace, apps, repository root.
const found = import.meta.glob("../../../../amplify_outputs.json", { eager: true, import: "default" });

export const amplifyOutputs: unknown = Object.values(found)[0];
