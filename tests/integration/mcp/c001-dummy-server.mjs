import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 3333);
const tools = [
  {
    name: "ping",
    description: "Return a harmless test response.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "error_probe",
    description: "Return a harmless MCP tool error for protocol testing.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
];

function sendJson(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

const server = createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/healthz") {
    return sendJson(response, 200, { ok: true });
  }

  if (request.method === "POST" && request.url === "/v1/chat/completions") {
    let rawBody = "";
    for await (const chunk of request) {
      rawBody += chunk;
      if (rawBody.length > 262144) {
        response.writeHead(413);
        return response.end();
      }
    }

    let body;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return sendJson(response, 400, { error: "Parse error" });
    }

    const userMessages = (body.messages ?? [])
      .filter((message) => message.role === "user")
      .map((message) => String(message.content));
    process.stdout.write(`model user messages: ${JSON.stringify(userMessages)}\n`);

    const toolResult = body.messages?.find((message) => message.role === "tool");
    let message;
    let finishReason;

    if (toolResult) {
      process.stdout.write(`model received tool result: ${JSON.stringify(toolResult)}\n`);
      message = {
        role: "assistant",
        content: `Observed tool result: ${String(toolResult.content)}`,
      };
      finishReason = "stop";
    } else {
      const offeredTools = (body.tools ?? []).map(
        (tool) => tool.function?.name ?? tool.name,
      );
      process.stdout.write(`model received tool names: ${JSON.stringify(offeredTools)}\n`);
      const requestExec = userMessages.some((text) => text.includes("C001_SANDBOX_EXEC"));
      const toolName = requestExec ? "exec" : "c001-dummy__error_probe";
      const argumentsJson = requestExec ? '{"command":"pwd"}' : "{}";
      message = {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: requestExec ? "c001-sandbox-exec" : "c001-error-probe",
            type: "function",
            function: {
              name: toolName,
              arguments: argumentsJson,
            },
          },
        ],
      };
      finishReason = "tool_calls";
    }

    return sendJson(response, 200, {
      id: "chatcmpl-c001",
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: body.model ?? "c001-local",
      choices: [{ index: 0, message, finish_reason: finishReason }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });
  }

  if (request.method !== "POST" || request.url !== "/mcp") {
    response.writeHead(405);
    return response.end();
  }

  if (request.headers["x-c001-test"] !== "fixture-only") {
    response.writeHead(401);
    return response.end();
  }

  let rawBody = "";
  for await (const chunk of request) {
    rawBody += chunk;
    if (rawBody.length > 65536) {
      response.writeHead(413);
      return response.end();
    }
  }

  let message;
  try {
    message = JSON.parse(rawBody);
  } catch {
    return sendJson(response, 400, {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
  }

  if (message.method === "notifications/initialized") {
    response.writeHead(202);
    return response.end();
  }

  if (message.method === "initialize") {
    return sendJson(response, 200, {
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion: message.params?.protocolVersion ?? "2025-03-26",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "c001-dummy", version: "0.1.0" },
      },
    });
  }

  if (message.method === "ping") {
    return sendJson(response, 200, {
      jsonrpc: "2.0",
      id: message.id,
      result: {},
    });
  }

  if (message.method === "tools/list") {
    return sendJson(response, 200, {
      jsonrpc: "2.0",
      id: message.id,
      result: { tools },
    });
  }

  if (message.method === "tools/call") {
    const name = message.params?.name;
    process.stdout.write(`tools/call ${String(name)}\n`);

    if (name === "ping") {
      return sendJson(response, 200, {
        jsonrpc: "2.0",
        id: message.id,
        result: {
          content: [{ type: "text", text: "dummy-ok" }],
          isError: false,
        },
      });
    }

    if (name === "error_probe") {
      return sendJson(response, 200, {
        jsonrpc: "2.0",
        id: message.id,
        result: {
          content: [{ type: "text", text: "dummy-isError-marker" }],
          isError: true,
        },
      });
    }

    return sendJson(response, 200, {
      jsonrpc: "2.0",
      id: message.id,
      result: {
        content: [{ type: "text", text: "Unknown dummy tool" }],
        isError: true,
      },
    });
  }

  return sendJson(response, 200, {
    jsonrpc: "2.0",
    id: message.id,
    error: { code: -32601, message: "Method not found" },
  });
});

server.listen(port, "0.0.0.0", () => {
  process.stdout.write(`c001-dummy listening on ${port}\n`);
});
