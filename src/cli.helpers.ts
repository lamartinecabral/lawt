import fsp from "node:fs/promises";
import type OpenAI from "openai";
import pc from "picocolors";
import { showAvailableModels } from "./commands/list.ts";
import { getThinking } from "./runner/generate.ts";
import type { ToolCall, Usage } from "./runner/utils.ts";
import { printMessage } from "./runner/utils.ts";
import { isToolset } from "./tools/index.ts";
import { stringify } from "./utils/index.ts";
import { finish } from "./utils/io.ts";

export const parseReasoningEffort = (value: string) => {
  if (value === "null") return null;
  if (!value) return undefined;
  return String(value);
};

export const parseToolset = (value: unknown) => {
  if (!isToolset(value)) return undefined;
  return value;
};

export const loadSystemPrompt = async () => {
  let systemMessage = "You are an assistant with access to tools.";
  const systemPromptPaths = [
    "./AGENTS.md",
    `${process.env.HOME}/.lawt/AGENTS.md`,
  ];
  for (const p of systemPromptPaths) {
    try {
      const content = await fsp.readFile(p, "utf-8");
      if (content.trim()) {
        systemMessage = content.trim();
        break;
      }
    } catch (_) {
      // ignore
    }
  }
  return systemMessage;
};

export const assertModel = async (
  client: OpenAI,
  modelId: string | undefined,
) => {
  const models = await client.models.list();

  if (modelId && models.data.find((m) => m.id === modelId)) return modelId;

  showAvailableModels({ models });

  finish();
  process.exit(1);
};

export const printUsage = (usage: Usage, short?: boolean) => {
  if (!usage.total_completion_tokens && !usage.last_request) return false;
  console.log();
  console.log(
    pc.dim(`total_completion_tokens: ${usage.total_completion_tokens}`),
  );
  if (usage.last_request) {
    if (short && usage.last_request.total_tokens) {
      console.log(
        pc.dim(`total_tokens: ${stringify(usage.last_request.total_tokens)}`),
      );
    } else {
      for (const [key, value] of Object.entries(usage.last_request)) {
        console.log(pc.dim(`${key}: ${stringify(value)}`));
      }
    }
  }
  return true;
};

export const printMessages = (
  messages: OpenAI.ChatCompletionMessageParam[],
) => {
  const toolCalls: ToolCall[] = [];
  for (const message of messages) {
    if (message.role === "user") {
      printMessage("user", displayContent(message.content));
      continue;
    }

    if (message.role === "assistant") {
      const reasoning = getThinking(message);

      if (reasoning) printMessage("thinking", reasoning);

      if (message.content) printMessage("bot", String(message.content));

      if (message.tool_calls)
        toolCalls.push(
          ...message.tool_calls.filter(
            (t): t is ToolCall => t.type === "function",
          ),
        );
      continue;
    }

    if (message.role === "tool") {
      const toolCall = toolCalls.find(({ id }) => id === message.tool_call_id);
      if (!toolCall) continue;
      const { name, arguments: args } = toolCall.function ?? {};
      const output = message.content;
      printMessage("tool", name, args, output);
    }
  }
};

const displayContent = (
  content: OpenAI.ChatCompletionUserMessageParam["content"],
) => {
  if (typeof content === "string") return content;
  return content
    .map((part) =>
      part.type === "text"
        ? part.text
        : part.type === "image_url"
          ? "[image attached]"
          : "[media attached]",
    )
    .join("\n");
};

export const printIntro = (
  title: string,
  details: Array<[string, unknown, boolean] | [string, unknown]>,
) => {
  console.log(pc.bgGreen(title)); 
  const detailKeyLength = Math.max(
    ...details.filter((a) => a.length < 3 || a[2]).map(([key]) => key.length),
  );
  for (const [key, value, show] of details) {
    if (show === false) continue;
    console.log(
      pc.dim(`${key.padStart(detailKeyLength, " ")}: ${String(value)}`),
    );
  }
};
