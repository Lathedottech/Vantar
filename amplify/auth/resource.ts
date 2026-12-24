import { defineAuth } from "@aws-amplify/backend";

// Cognito user pool for the Workspace (B-004).
// Groups drive authorization in AppSync (B-007, B-012). Self sign-up is disabled
// in backend.ts. Users are created by an administrator only.
export const auth = defineAuth({
  loginWith: {
    email: true,
  },
  groups: ["Admin", "Approver", "Viewer"],
  // Approvers and Admins authorize destructive actions, so TOTP is required.
  multifactor: { mode: "REQUIRED", totp: true, sms: false },
});
