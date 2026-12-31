// Reads the Cognito settings the Workspace needs from the Amplify outputs file (B-016).
// Pure and strict: anything that is missing, mistyped or from another region gives null, and the app
// then shows a configuration error instead of a sign-in form.

/**
 * The Content-Security-Policy in customHttp.yml allows connections to Cognito in this region only.
 * Keep the two in step. A pool in another region would be blocked by the browser, so it is refused here with a clear error.
 */
export const EXPECTED_REGION = "eu-central-1";

export interface CognitoConfig {
  userPoolId: string;
  userPoolClientId: string;
}

const USER_POOL_ID = new RegExp(`^${EXPECTED_REGION}_[A-Za-z0-9]{6,32}$`);
const CLIENT_ID = /^[A-Za-z0-9]{10,64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Only the user pool and its client are used. The identity pool is left out on purpose, so the browser
 * never asks for AWS credentials: it does not need any, because the API is called with the user's token.
 */
export function readCognitoConfig(outputs: unknown): CognitoConfig | null {
  if (!isRecord(outputs)) return null;
  const auth = outputs["auth"];
  if (!isRecord(auth)) return null;

  const userPoolId = auth["user_pool_id"];
  const userPoolClientId = auth["user_pool_client_id"];
  if (typeof userPoolId !== "string" || !USER_POOL_ID.test(userPoolId)) return null;
  if (typeof userPoolClientId !== "string" || !CLIENT_ID.test(userPoolClientId)) return null;

  return { userPoolId, userPoolClientId };
}
