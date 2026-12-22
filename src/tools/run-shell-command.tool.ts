import { spawn } from "node:child_process";
import z from "zod";
import { hasMessage } from "../utils/index.ts";
import { fail, ok, TOOL_OUTPUT_LIMIT, tool } from "./utils.ts";

const SHELL_COMMAND_TIMEOUT = 15000;

export const run_shell_command = tool({
  name: "run_shell_command",
  description: "Execute shell commands.",
  schema: z.object({
    command: z.string().describe("The shell command to run."),
    limit: z
      .number()
      .optional()
      .describe(
        `The maximum number of characters to return from the command output. Defaults to ${TOOL_OUTPUT_LIMIT}.`,
      ),
    timeout: z
      .number()
      .optional()
      .describe(
        `The maximum time in milliseconds to wait for the command to complete. Defaults to ${SHELL_COMMAND_TIMEOUT}.`,
      ),
  }),
  async execute(args) {
    try {
      const command = String(args.command ?? "").trim();
      if (!command) {
        return fail("Command must be a non-empty string.");
      }

      if (args.limit && args.limit < 1) {
        return fail("Limit must be a positive integer.");
      }

      const timeout = args.timeout ?? SHELL_COMMAND_TIMEOUT;

      const result = await runCommand(command, [], timeout);
      return ok(
        result.stdout && !result.stderr
          ? result.stdout
          : JSON.stringify({
              ...(result.stdout ? { stdout: result.stdout } : {}),
              ...(result.stderr ? { stderr: result.stderr } : {}),
              ...(!result.stdout && !result.stderr ? result : {}),
            }),
        args.limit ?? TOOL_OUTPUT_LIMIT,
      );
    } catch (err) {
      return fail(hasMessage(err) ? err.message : String(err));
    }
  },
});

function runCommand(command: string, args: string[], timeout: number) {
  return new Promise<{
    stdout: string;
    stderr: string;
    code: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      shell: true,
      timeout,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", (error) => {
      reject(error);
    });

    child.on("close", (code, signal) => {
      resolve({ stdout, stderr, code, signal });
    });
  });
}
