import fsp from "node:fs/promises";
import type OpenAI from "openai";
import { showAvailableModels } from "./commands/list.ts";
import { isToolset } from "./tools/index.ts";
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
