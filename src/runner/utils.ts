import type OpenAI from "openai";
import pc from "picocolors";
import { ellipsis, stringify } from "../utils/index.ts";
import { Pause } from "../utils/io.ts";
import type { Session } from "../utils/session.ts";

export const isUsersTurn = (session: Session) => {
  if (!session.messages.length) return true;
  const lastMessage = session.messages[session.messages.length - 1];
  return lastMessage.role !== "user" && lastMessage.role !== "tool";
};

export const done = (
  finishReason: FinishReason,
  usage?: Usage,
  timings?: GenerateResult["timings"],
) => {
  return { finishReason, usage, timings };
};

export type FinishReason =
  | "done"
  | "cancelled"
  | "exit_command"
  | "usage_command"
  | "timings_command"
  | "export_command"
  | "export_toolcalls_command";

export type Usage = {
  last_request: GenerateResult["usage"];
  total_completion_tokens: number;
};

export type GenerateResult = Partial<
  { content: string } & Thinking & { tool_calls: ToolCall[] } & {
      finish_reason: string;
    } & {
      usage?: OpenAI.Completions.CompletionUsage | null;
      timings?: Record<string, unknown> | null;
    }
>;

export type Thinking = {
  reasoning?: string;
  reasoning_content?: string;
};

export type ToolCall = OpenAI.ChatCompletionMessageFunctionToolCall;

export const printMessage = (
  label: "user" | "bot" | "thinking" | "tool",
  ...content: unknown[]
) => {
  const color = (() => {
    switch (label) {
      case "user":
        return pc.green;
      case "bot":
        return pc.blue;
      case "thinking":
        return pc.magenta;
      case "tool":
        return pc.yellow;
    }
  })();
  console.log(color(`\n--- ${label} ---`));
  if (!content.length) return;
  switch (label) {
    case "tool": {
      const [name, args, output] = content;
      console.log(
        [
          `> ${ellipsis(`${name}(${stringify(args)})`, 300)}`,
          pc.dim(ellipsis(stringify(output), 300, 5)),
        ].join("\n"),
      );
      break;
    }
    case "thinking": {
      console.log(pc.dim(content.join("\n")));
      break;
    }
    default: {
      console.log(content.join("\n"));
    }
  }
};

export const sleep = async (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

export class RateLimiter {
  private nextAvailableTime = 0;
  private minInterval: number;

  constructor(minInterval: number) {
    this.minInterval = minInterval;
  }

  wait(): Promise<void> {
    const now = Date.now();
    const waitTime = Math.max(0, this.nextAvailableTime - now);
    this.nextAvailableTime = now + waitTime + this.minInterval;
    return sleep(waitTime);
  }
}

export const setPauseEnabled = (enabled: boolean) => Pause.setEnabled(enabled);
export const waitIfPaused = async () => {
  if (!Pause.isPaused) return;
  console.log(pc.green("\nPaused"), pc.dim("(Press Space to resume)"));
  await Pause.wait();
  console.log(pc.green("\nResuming..."));
};
