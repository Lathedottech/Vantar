export type GraphRegistration = "ENTRA" | "INTUNE_READ" | "INTUNE_WIPE";

export interface GraphAuthConfig {
  readonly tenantId: string;
  readonly clientId: string;
  /** Secrets Manager ARN of the certificate secret. Never the secret value. */
  readonly secretArn: string;
}

const CLIENT_VAR: Record<GraphRegistration, string> = {
  ENTRA: "VANTAR_ENTRA_CLIENT_ID",
  INTUNE_READ: "VANTAR_INTUNE_READ_CLIENT_ID",
  INTUNE_WIPE: "VANTAR_INTUNE_WIPE_CLIENT_ID",
};
const SECRET_VAR: Record<GraphRegistration, string> = {
  ENTRA: "VANTAR_ENTRA_SECRET_ARN",
  INTUNE_READ: "VANTAR_INTUNE_READ_SECRET_ARN",
  INTUNE_WIPE: "VANTAR_INTUNE_WIPE_SECRET_ARN",
};

/** Reads names from a caller-supplied env record (this package never touches process.env). Throws on missing or non-ARN values. */
export function graphAuthConfigFromEnv(env: Readonly<Record<string, string | undefined>>, which: GraphRegistration): GraphAuthConfig {
  const tenantId = env["VANTAR_TENANT_ID"];
  const clientId = env[CLIENT_VAR[which]];
  const secretArn = env[SECRET_VAR[which]];
  if (!tenantId || !/^[A-Za-z0-9-]{1,64}$/.test(tenantId)) throw new Error("graph-auth config: VANTAR_TENANT_ID missing or invalid");
  if (!clientId || !/^[A-Za-z0-9-]{1,64}$/.test(clientId)) throw new Error(`graph-auth config: ${CLIENT_VAR[which]} missing or invalid`);
  if (!secretArn || !/^arn:aws[a-z-]*:secretsmanager:[a-z0-9-]+:\d{12}:secret:[A-Za-z0-9/_+=.@-]+$/.test(secretArn)) {
    throw new Error(`graph-auth config: ${SECRET_VAR[which]} must be a Secrets Manager ARN`);
  }
  return { tenantId, clientId, secretArn };
}
