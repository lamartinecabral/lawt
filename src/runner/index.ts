import type OpenAI from "openai";
import ora from "ora";
import pc from "picocolors";
import type { Toolset } from "../tools/index.ts";
import { executeToolCall, toolsToOpenAIFormat } from "../tools/index.ts";
import { Abortables, RateLimiter, sleep } from "../utils/index.ts";
import type { Usage } from "../utils/io.ts";
import { input, printMessage } from "../utils/io.ts";
import type { Session } from "../utils/session.ts";
import type { GenerateResult, Thinking, ToolCall } from "./generate.ts";
import {
  appendThinking,
  extraContent,
  generate,
  getThinking,
} from "./generate.ts";

type FinishReason =
  | "done"
  | "cancelled"
  | "exit_command"
  | "usage_command"
  | "timings_command"
  | "export_command"
  | "export_toolcalls_command";

type RunType = (_args: {
  client: OpenAI;
  modelId: string;
  session: Session;
  toolset: Toolset;
  reasoningEffort: string | null | undefined;
  otherSettings: Record<string, unknown>;
}) => Promise<ReturnType<typeof done>>;

const rateLimiter = new RateLimiter(1000);

export const run: RunType = async ({
  client,
  modelId,
  session,
  toolset,
  reasoningEffort,
  otherSettings,
}) => {
  if (isUsersTurn(session)) {
    printMessage("user");

    const prompt = (await input()).trim();

    if (["/exit", "/quit"].includes(prompt)) return done("exit_command");
    if (prompt === "/usage") return done("usage_command");
    if (prompt === "/timings") return done("timings_command");
    if (prompt.startsWith("/export"))
      return prompt.includes("tool")
        ? done("export_toolcalls_command")
        : done("export_command");

    session.push({ role: "user", content: prompt });
  }

  const usage: Usage = {
    last_request: undefined,
    total_completion_tokens: 0,
  };
  let timings: GenerateResult["timings"] = null;

  while (true) {
    const spinner = ora().start();

    const controller = {
      instance: new AbortController(),
      get signal() {
        return this.instance.signal;
      },
      aborted: false,
      abort: function () {
        this.instance.abort();
        if (spinner.isSpinning) spinner.stop();
        this.aborted = true;
      },
    };

    Abortables.add(controller);

    let stream: ReturnType<typeof generate>;
    try {
      await rateLimiter.wait();
      stream = generate({
        client,
        model: modelId,
        session,
        tools: await toolsToOpenAIFormat(toolset),
        reasoningEffort,
        otherSettings,
        stream: true,
        signal: controller.signal,
      });
    } catch (err) {
      if (controller.aborted) {
        Abortables.delete(controller);
        if (!isUsersTurn(session)) {
          session.push({ role: "assistant", content: "" });
          printMessage("bot", "");
        }
        return done("cancelled");
      } else {
        throw err;
      }
    }

    let content = "";
    const thinking: Thinking = {};
    const toolCalls: ToolCall[] = [];

    let mode = "";
    for await (const delta of stream) {
      if (spinner.isSpinning) spinner.stop();
      const reasoning = getThinking(delta);
      appendThinking(thinking, delta);
      if (delta.content) content += delta.content;
      if (delta.tool_calls?.length) toolCalls.push(...delta.tool_calls);
      if (!delta.finish_reason) {
        if (reasoning) {
          if (mode !== "thinking") {
            if (mode) console.log("");
            printMessage("thinking");
            mode = "thinking";
            process.stdout.write(pc.dim(reasoning.trimStart()));
          } else {
            process.stdout.write(pc.dim(reasoning));
          }
        }
        if (delta.content) {
          if (mode !== "content") {
            if (mode) console.log("");
            printMessage("bot");
            mode = "content";
          }
          process.stdout.write(delta.content);
        }
      } else {
        if (mode) {
          mode = "";
          console.log("");
        } else {
          if (reasoning) printMessage("thinking", reasoning);
          if (delta.content) printMessage("bot", delta.content);
        }
      }
      if (delta.usage) {
        usage.last_request = delta.usage;
        usage.total_completion_tokens += Number(delta.usage.completion_tokens);
      }
      if (delta.timings) {
        timings = delta.timings;
      }
    }

    Abortables.delete(controller);

    session.push({
      role: "assistant",
      ...thinking,
      content,
      tool_calls: toolCalls.length ? toolCalls : undefined,
    });

    if (!toolCalls.length) {
      if (controller.aborted) return done("cancelled");
      return done("done", usage, timings);
    }

    const imageParts: OpenAI.ChatCompletionContentPart[] = [];
    for (const toolCall of toolCalls) {
      const tool_name = toolCall.function?.name ?? "";
      const args = toolCall.function?.arguments ?? "";
      const { result } = await executeToolCall(tool_name, args);
      const content = result.success ? result.data : `Error: ${result.error}`;
      session.push({
        role: "tool",
        tool_call_id: toolCall.id ?? "",
        content,
        ...extraContent(toolCall),
      });

      if (result.success && result.image) {
        imageParts.push({
          type: "text",
          text: `Image returned by ${tool_name}: ${content}`,
        });
        imageParts.push({
          type: "image_url",
          image_url: {
            url: `data:${result.image.mimeType};base64,${result.image.base64}`,
          },
        });
      }

      printMessage("tool", tool_name, args, content);
      await sleep(200);
    }

    if (imageParts.length) {
      session.push({ role: "user", content: imageParts });
    }
  }
};

const done = (
  finishReason: FinishReason,
  usage?: Usage,
  timings?: GenerateResult["timings"],
) => {
  return { finishReason, usage, timings };
};

const isUsersTurn = (session: Session) => {
  if (!session.messages.length) return true;
  const lastMessage = session.messages[session.messages.length - 1];
  return lastMessage.role !== "user" && lastMessage.role !== "tool";
};
