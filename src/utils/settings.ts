import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Toolset } from "../tools/index.ts";
import { isToolset } from "../tools/index.ts";

export type LawtSettings = {
  model?: string;
  reasoningEffort?: string | null;
  toolset?: Toolset;
  temperature?: number;
  top_p?: number;
  top_k?: number;
  provider?: {
    inference?: string;
  };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const settingsPath = () =>
  path.join(process.env.HOME || os.homedir(), ".lawt", "settings.json");

export const loadSettings = async (): Promise<LawtSettings> => {
  try {
    const value: unknown = JSON.parse(
      await fsp.readFile(settingsPath(), "utf8"),
    );
    if (!isRecord(value)) return {};

    const { model, reasoningEffort, provider, toolset, ...rest } = value;
    return {
      ...rest,
      ...(typeof model === "string" ? { model } : {}),
      ...(isToolset(toolset) ? { toolset } : {}),
      ...(typeof reasoningEffort === "string" || reasoningEffort === null
        ? { reasoningEffort }
        : {}),
      ...(isRecord(provider) && typeof provider.inference === "string"
        ? { provider: { inference: provider.inference } }
        : {}),
    };
  } catch (_) {
    return {};
  }
};

export const saveSettings = async (settings: {
  model: string;
  reasoningEffort: string | null | undefined;
  toolset?: Toolset | undefined;
}): Promise<void> => {
  const filePath = settingsPath();
  let existing: Record<string, unknown> = {};

  try {
    const value: unknown = JSON.parse(await fsp.readFile(filePath, "utf8"));
    if (isRecord(value)) existing = value;
  } catch (_) {
    // A missing or malformed settings file can be replaced with valid settings.
  }

  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(
    filePath,
    `${JSON.stringify(
      {
        ...existing,
        model: settings.model,
        reasoningEffort: settings.reasoningEffort,
        toolset: settings.toolset,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
};

export const setInferenceProvider = async (
  providerId: string,
): Promise<void> => {
  const filePath = settingsPath();
  let existing: Record<string, unknown> = {};

  try {
    const value: unknown = JSON.parse(await fsp.readFile(filePath, "utf8"));
    if (isRecord(value)) existing = value;
  } catch (_) {
    // A missing or malformed settings file can be replaced with valid settings.
  }

  const provider = isRecord(existing.provider) ? existing.provider : {};
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(
    filePath,
    `${JSON.stringify(
      { ...existing, provider: { ...provider, inference: providerId } },
      null,
      2,
    )}\n`,
    "utf8",
  );
};
