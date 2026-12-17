import z from "zod";
import { fail, ok, runCommand, TOOL_OUTPUT_LIMIT, tool } from "./utils.ts";

export const run_shell_command = tool({
  name: "run_shell_command",
  description: "This tool allows you to execute shell commands.",
  schema: z.object({
    command: z.string().describe("The shell command to run."),
    limit: z
      .number()
      .optional()
      .describe(
        `The maximum number of characters to return from the command output. Defaults to ${TOOL_OUTPUT_LIMIT}.`,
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

      const result = await runCommand(command);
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
      return fail(err instanceof Error ? err.message : String(err));
    }
  },
});
