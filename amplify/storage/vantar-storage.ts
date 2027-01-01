import { CfnOutput, Duration, RemovalPolicy, type Stack } from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as kms from "aws-cdk-lib/aws-kms";

// Session and AuditEvent tables and the grant HMAC key (B-007).
// These are plain DynamoDB tables, outside the Amplify Data model, so no AppSync path can reach them.
// Access is given only through the grant functions below. See docs/02-aws/data-permission-matrix.md.

/** Item writes that change or remove an existing audit event. No Vantar role may perform them. */
export const AUDIT_FORBIDDEN_ACTIONS = [
  "dynamodb:UpdateItem",
  "dynamodb:DeleteItem",
  "dynamodb:BatchWriteItem",
  "dynamodb:PartiQLUpdate",
  "dynamodb:PartiQLDelete",
] as const;

export interface VantarStorage {
  readonly sessionTable: dynamodb.Table;
  readonly auditTable: dynamodb.Table;
  readonly grantKey: kms.Key;
}

export function defineVantarStorage(stack: Stack): VantarStorage {
  // Session: one item per agent session. Expired items are removed by TTL (epoch seconds in `ttl`).
  const sessionTable = new dynamodb.Table(stack, "SessionTable", {
    partitionKey: { name: "sessionId", type: dynamodb.AttributeType.STRING },
    billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
    encryption: dynamodb.TableEncryption.AWS_MANAGED,
    timeToLiveAttribute: "ttl",
    removalPolicy: RemovalPolicy.DESTROY,
  });

  // AuditEvent: one hash chain per request (partition requestId, sort sequence).
  // Kept on stack deletion, protected from table deletion, with point-in-time recovery.
  // Append-only for everyone: the table policy denies every item write that changes or removes an event,
  // to all principals in the account, administrators included. An IAM allow cannot override it.
  // Resource "*" means this table (a table policy cannot name its own ARN without a circular reference).
  const auditTable = new dynamodb.Table(stack, "AuditEventTable", {
    partitionKey: { name: "requestId", type: dynamodb.AttributeType.STRING },
    sortKey: { name: "sequence", type: dynamodb.AttributeType.NUMBER },
    billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
    encryption: dynamodb.TableEncryption.AWS_MANAGED,
    pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
    deletionProtection: true,
    removalPolicy: RemovalPolicy.RETAIN,
    resourcePolicy: new iam.PolicyDocument({
      statements: [
        new iam.PolicyStatement({
          sid: "AuditEventsAreAppendOnly",
          effect: iam.Effect.DENY,
          principals: [new iam.AnyPrincipal()],
          actions: [...AUDIT_FORBIDDEN_ACTIONS],
          resources: ["*"],
        }),
      ],
    }),
  });
  auditTable.addGlobalSecondaryIndex({
    indexName: "bySession",
    partitionKey: { name: "sessionId", type: dynamodb.AttributeType.STRING },
    sortKey: { name: "occurredAt", type: dynamodb.AttributeType.STRING },
  });

  // Grant signing key: HMAC, not exportable. Automatic rotation is not available for HMAC keys;
  // rotation uses a new key and the grant keyId claim (D-073).
  const grantKey = new kms.Key(stack, "GrantHmacKey", {
    description: "Vantar execution grant HMAC key (A-018, B-007)",
    keySpec: kms.KeySpec.HMAC_256,
    keyUsage: kms.KeyUsage.GENERATE_VERIFY_MAC,
    alias: "alias/vantar-grant-hmac",
    removalPolicy: RemovalPolicy.RETAIN,
    pendingWindow: Duration.days(7),
  });

  new CfnOutput(stack, "SessionTableName", { value: sessionTable.tableName });
  new CfnOutput(stack, "AuditEventTableName", { value: auditTable.tableName });
  new CfnOutput(stack, "GrantKeyArn", { value: grantKey.keyArn });

  return { sessionTable, auditTable, grantKey };
}

/**
 * Gateway, approval resolver, adapters: add events. The only write is PutItem. Query on the table (not the
 * index) lets the B-013 writer read the request's chain head to set sequence and prevEventHash.
 */
export function grantAuditAppend(storage: VantarStorage, grantee: iam.IGrantable): void {
  iam.Grant.addToPrincipal({
    grantee,
    actions: ["dynamodb:PutItem", "dynamodb:Query"],
    resourceArns: [storage.auditTable.tableArn],
  });
}

/** Audit reader: read events of a request or a session. */
export function grantAuditRead(storage: VantarStorage, grantee: iam.IGrantable): void {
  iam.Grant.addToPrincipal({
    grantee,
    actions: ["dynamodb:GetItem", "dynamodb:Query"],
    resourceArns: [storage.auditTable.tableArn, `${storage.auditTable.tableArn}/index/*`],
  });
}

/** Gateway: create, read and update sessions. No delete: sessions end by status and TTL. */
export function grantSessionAccess(storage: VantarStorage, grantee: iam.IGrantable): void {
  iam.Grant.addToPrincipal({
    grantee,
    actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"],
    resourceArns: [storage.sessionTable.tableArn],
  });
}

/** Gateway and approval resolver: sign grants. */
export function grantGrantSigning(storage: VantarStorage, grantee: iam.IGrantable): void {
  storage.grantKey.grant(grantee, "kms:GenerateMac");
}

/** Adapters: verify grants. They can never sign one. */
export function grantGrantVerification(storage: VantarStorage, grantee: iam.IGrantable): void {
  storage.grantKey.grant(grantee, "kms:VerifyMac");
}
