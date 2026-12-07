import {
  LATEST_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
  type JSONRPCRequest,
  type JSONRPCMessage,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  bridgeInstructions,
  bridgeServerInfo,
  toolInputs,
} from "../shared/bridge-tool-inputs";

export class NoMatchingWindow extends Error {}

/** Discovery is tried again on the next request, even after offline initialization. */
export function offlineResponse(
  request: JSONRPCRequest,
  message: string,
): JSONRPCMessage {
  const { id, method, params } = request;
  const response = { jsonrpc: "2.0" as const, id };
  switch (method) {
    case "initialize": {
      const version = params?.protocolVersion;
      return {
        ...response,
        result: {
          protocolVersion:
            typeof version === "string" &&
            SUPPORTED_PROTOCOL_VERSIONS.includes(version)
              ? version
              : LATEST_PROTOCOL_VERSION,
          serverInfo: bridgeServerInfo,
          instructions: bridgeInstructions,
          capabilities: { tools: {}, resources: {} },
        },
      };
    }
    case "ping":
      return { ...response, result: {} };
    case "tools/list":
      return {
        ...response,
        result: {
          tools: Object.entries(toolInputs).map(([name, input]) => ({
            name,
            inputSchema: z.toJSONSchema(z.object(input)),
          })),
        },
      };
    case "tools/call":
      return {
        ...response,
        result: { isError: true, content: [{ type: "text", text: message }] },
      };
    case "resources/list":
      return { ...response, result: { resources: [] } };
    case "resources/templates/list":
      return { ...response, result: { resourceTemplates: [] } };
    default:
      return { ...response, error: { code: -32601, message } };
  }
}
