import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { jsonSchema, tool, type JSONSchema7, type ToolSet } from "ai";

export interface McpBridge {
  tools: ToolSet;
  close: () => Promise<void>;
}

function parseMcpCallResult(res: {
  isError?: boolean;
  content?: Array<{ type: string; text?: string }>;
}): { isError: boolean; result: unknown } {
  const textPart = res.content?.find((c) => c.type === "text" && c.text);
  let parsed: unknown = textPart?.text ?? res;

  if (textPart?.text) {
    try {
      parsed = JSON.parse(textPart.text);
    } catch {
      parsed = textPart.text;
    }
  }

  return {
    isError: Boolean(res.isError),
    result: parsed,
  };
}

export async function createMcpToolBridge(
  authorizationHeader: string,
): Promise<McpBridge> {
  const port = process.env.PORT ?? "4000";
  const mcpUrl = new URL(`http://127.0.0.1:${port}/mcp`);

  const client = new Client({
    name: "twiggy-genie-agent",
    version: "0.1.0",
  });

  const transport = new StreamableHTTPClientTransport(mcpUrl, {
    requestInit: {
      headers: {
        Authorization: authorizationHeader,
      },
    },
  });

  await client.connect(transport);

  try {
    const { tools: mcpTools } = await client.listTools();
    const tools: ToolSet = {};

    for (const mcpTool of mcpTools) {
      const schema: JSONSchema7 =
        mcpTool.inputSchema && typeof mcpTool.inputSchema === "object"
          ? (mcpTool.inputSchema as JSONSchema7)
          : { type: "object", properties: {} };

      tools[mcpTool.name] = tool({
        description: mcpTool.description ?? mcpTool.name,
        inputSchema: jsonSchema<Record<string, unknown>>(schema),
        execute: async (args) => {
          const callRes = await client.callTool({
            name: mcpTool.name,
            arguments: args ?? {},
          });
          return parseMcpCallResult(
            callRes as {
              isError?: boolean;
              content?: Array<{ type: string; text?: string }>;
            },
          );
        },
      });
    }

    return {
      tools,
      close: () => client.close(),
    };
  } catch (err) {
    await client.close().catch(() => undefined);
    throw err;
  }
}
