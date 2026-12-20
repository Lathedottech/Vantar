import { defineBackend } from "@aws-amplify/backend";
import { auth } from "./auth/resource";

const backend = defineBackend({
  auth,
});

// Self sign-up off (B-004 acceptance: unauthenticated users cannot create accounts).
// Accounts for judges are created by an administrator and kept short-lived.
const { cfnUserPool } = backend.auth.resources.cfnResources;
cfnUserPool.adminCreateUserConfig = {
  allowAdminCreateUserOnly: true,
};
