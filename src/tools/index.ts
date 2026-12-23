import type OpenAI from "openai";
import { file_search } from "./file-search.tool.ts";
import { grep_search } from "./grep-search.tool.ts";
import { list_directory } from "./list-directory.tool.ts";
import { load_pdf } from "./load-pdf.tool.ts";
import { read_file } from "./read-file.tool.ts";
import { replace_string_in_file } from "./replace-string-in-file.tool.ts";
import { run_shell_command } from "./run-shell-command.tool.ts";
import type { tool } from "./utils.ts";
import { fail, hasMessage } from "./utils.ts";
import { view_image } from "./view-image.tool.ts";
import { fetch_page_content, web_search } from "./web-search.tool.ts";
import { write_file } from "./write-file.tool.ts";

// biome-ignore lint/suspicious/noExplicitAny: must allow any tool
type Tools = Record<string, ReturnType<typeof tool<any>>>;

const READ_TOOLS: Tools = {
  list_directory,
  read_file,
  file_search,
  grep_search,
};

const WRITE_TOOLS: Tools = {
  write_file,
  replace_string_in_file,
};

const TERMINAL_TOOLS: Tools = {
  run_shell_command,
};

const EXTRA_TOOLS: Tools = {
  web_search,
  fetch_page_content,
  load_pdf,
  view_image,
};

const toolsets = {
  all: { ...EXTRA_TOOLS, ...READ_TOOLS, ...WRITE_TOOLS, ...TERMINAL_TOOLS },
  essential: { ...READ_TOOLS, ...WRITE_TOOLS, ...TERMINAL_TOOLS },
  terminal: { ...WRITE_TOOLS, ...TERMINAL_TOOLS },
  readonly: { ...READ_TOOLS, ...EXTRA_TOOLS },
};

export type Toolset = keyof typeof toolsets;
export const isToolset = (value: unknown): value is Toolset =>
  typeof value === "string" && value in toolsets;

export function toolsToOpenAIFormat(toolset: Toolset = "all") {
  const tools = toolsets[toolset] || toolsets.all;
  return Object.values(tools).map<OpenAI.ChatCompletionFunctionTool>(
    (tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.schema.toJSONSchema(),
      },
    }),
  );
}

export async function executeToolCall(name: string, rawArgs: unknown) {
  let args = {};

  try {
    args = parseToolArgs(rawArgs);
  } catch (err) {
    return {
      name,
      args,
      result: fail(hasMessage(err) ? err.message : String(err)),
    };
  }

  const tool = toolsets.all[name];
  if (!tool) {
    return {
      name,
      args,
      result: fail(`Unknown tool: ${name}`),
    };
  }

  const parsed = tool.schema.safeParse(args);
  if (!parsed.success) {
    return {
      name,
      args,
      result: fail(`Validation error: ${parsed.error.message}`),
    };
  }

  const result = await tool.execute(parsed.data);
  return {
    name,
    args,
    result,
  };
}

function parseToolArgs(rawArgs) {
  if (typeof rawArgs === "string") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawArgs);
    } catch (err) {
      throw new Error(
        `Invalid tool arguments JSON: ${hasMessage(err) ? err.message : String(err)}`,
        { cause: err },
      );
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Tool arguments must be a JSON object");
    }
    return parsed;
  }

  if (!rawArgs || typeof rawArgs !== "object" || Array.isArray(rawArgs)) {
    throw new Error("Tool arguments must be an object");
  }

  return rawArgs;
}
