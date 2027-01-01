import { defineBackend } from "@aws-amplify/backend";
import { CfnOutput, RemovalPolicy } from "aws-cdk-lib";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import { auth } from "./auth/resource";
import { data } from "./data/resource";
import { gateway } from "./functions/gateway/resource";
import { defineVantarStorage } from "./storage/vantar-storage";

const backend = defineBackend({
  auth,
  data,
  gateway,
});

// Self sign-up off (B-004 acceptance: unauthenticated users cannot create accounts).
// Accounts for judges are created by an administrator and kept short-lived.
const { cfnUserPool } = backend.auth.resources.cfnResources;
cfnUserPool.adminCreateUserConfig = {
  allowAdminCreateUserOnly: true,
};

// No guest access: the identity pool must not issue credentials to unauthenticated users.
backend.auth.resources.cfnResources.cfnIdentityPool.allowUnauthenticatedIdentities = false;

// Password policy: 12 characters minimum.
cfnUserPool.policies = {
  passwordPolicy: {
    minimumLength: 12,
    requireLowercase: true,
    requireUppercase: true,
    requireNumbers: true,
    requireSymbols: true,
  },
};

// Runtime Gateway (B-010): public HTTP API in front of the stub Lambda.
const gatewayFn = backend.gateway.resources.lambda;

// No reserved concurrency: the account Lambda quota is 10 and AWS keeps 10 unreserved,
// so any reservation fails the deploy. API Gateway throttling below caps the cost of abuse.
// Re-add reservedConcurrentExecutions once the "Concurrent executions" quota is raised.

const apiStack = backend.createStack("vantar-gateway-api");

const accessLogs = new logs.LogGroup(apiStack, "GatewayAccessLogs", {
  retention: logs.RetentionDays.TWO_WEEKS,
  removalPolicy: RemovalPolicy.DESTROY,
});

const api = new apigwv2.CfnApi(apiStack, "GatewayHttpApi", {
  name: "vantar-gateway",
  protocolType: "HTTP",
});

const integration = new apigwv2.CfnIntegration(apiStack, "GatewayIntegration", {
  apiId: api.ref,
  integrationType: "AWS_PROXY",
  integrationUri: gatewayFn.functionArn,
  payloadFormatVersion: "2.0",
});

// Only the two routes from mcp-integration.md. Anything else has no route and gets 404.
new apigwv2.CfnRoute(apiStack, "RouteMcp", {
  apiId: api.ref,
  routeKey: "ANY /mcp",
  target: `integrations/${integration.ref}`,
});
new apigwv2.CfnRoute(apiStack, "RouteAgent", {
  apiId: api.ref,
  routeKey: "ANY /agent/{proxy+}",
  target: `integrations/${integration.ref}`,
});

// Throttling and access logs. The log format has no headers, so tokens never reach the logs.
new apigwv2.CfnStage(apiStack, "GatewayStage", {
  apiId: api.ref,
  stageName: "$default",
  autoDeploy: true,
  defaultRouteSettings: {
    throttlingBurstLimit: 20,
    throttlingRateLimit: 10,
  },
  accessLogSettings: {
    destinationArn: accessLogs.logGroupArn,
    format: JSON.stringify({
      requestId: "$context.requestId",
      routeKey: "$context.routeKey",
      status: "$context.status",
      responseLatency: "$context.responseLatency",
      integrationError: "$context.integrationErrorMessage",
    }),
  },
});

// Only API Gateway may invoke the function, and only through this API.
// The permission lives in the API stack: putting it in the function stack makes the
// function stack depend on the API stack, which already depends on the function (circular).
new lambda.CfnPermission(apiStack, "ApiGatewayInvoke", {
  action: "lambda:InvokeFunction",
  functionName: gatewayFn.functionArn,
  principal: "apigateway.amazonaws.com",
  sourceArn: `arn:aws:execute-api:${apiStack.region}:${apiStack.account}:${api.ref}/*`,
});

new CfnOutput(apiStack, "GatewayUrl", {
  value: `https://${api.ref}.execute-api.${apiStack.region}.amazonaws.com`,
  description: "Runtime Gateway base URL (B-010 stub)",
});

// Session and AuditEvent tables and the grant HMAC key (B-007). No role gets access yet:
// the stub gateway uses none of them. Access is added with the grant functions in
// amplify/storage/vantar-storage.ts when the A-019 pipeline is hosted.
defineVantarStorage(backend.createStack("vantar-storage"));
