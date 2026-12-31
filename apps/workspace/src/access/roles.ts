// Which Workspace screens each Cognito group sees (B-016).
// These rules only decide what the UI shows. The backend enforces access (api-contracts.md section 4).
// Group names are matched exactly, case-sensitive. Unknown groups are ignored (fail closed).

export const ROLES = ["Admin", "Approver", "Viewer"] as const;
export type Role = (typeof ROLES)[number];

export const SCREENS = ["agents", "decisions", "approvals", "audit"] as const;
export type Screen = (typeof SCREENS)[number];

const SCREENS_BY_ROLE: Readonly<Record<Role, readonly Screen[]>> = {
  Admin: ["agents", "decisions", "approvals", "audit"],
  Approver: ["decisions", "approvals", "audit"],
  Viewer: ["agents", "decisions", "approvals", "audit"],
};

/** Known roles the user holds, from the cognito:groups claim. Anything else is ignored. */
export function rolesFromGroups(groups: unknown): Role[] {
  if (!Array.isArray(groups)) return [];
  return ROLES.filter((role) => groups.includes(role));
}

/** Union of screens over all of the user's roles. Additive, as in Cognito group rules. */
export function screensFor(groups: unknown): Screen[] {
  const allowed = new Set<Screen>();
  for (const role of rolesFromGroups(groups)) {
    for (const screen of SCREENS_BY_ROLE[role]) allowed.add(screen);
  }
  return SCREENS.filter((screen) => allowed.has(screen));
}

export function canOpen(groups: unknown, screen: Screen): boolean {
  return screensFor(groups).includes(screen);
}

/** Only Approvers resolve approvals (api-contracts.md section 4). The Approve and Reject buttons follow this. */
export function canResolveApprovals(groups: unknown): boolean {
  return rolesFromGroups(groups).includes("Approver");
}
