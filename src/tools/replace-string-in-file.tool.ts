import fsp from "node:fs/promises";
import z from "zod";
import { hasMessage } from "../utils/index.ts";
import { fail, getResolvedPath, ok, tool } from "./utils.ts";

export const replace_string_in_file = tool({
  name: "replace_string_in_file",
  description: "Edit a text file by replacing an exact string.",
  schema: z.object({
    path: z.string().describe("The relative path of the file to update."),
    old_text: z
      .string()
      .describe("Exact text to replace. Empty appends new_text."),
    new_text: z.string().describe("Replacement text. Empty deletes old_text."),
    replace_all: z
      .boolean()
      .optional()
      .describe("Replace every match. Defaults to false."),
  }),
  async execute(args) {
    try {
      const resolvedPath = getResolvedPath(args.path);
      const stats = await fsp.stat(resolvedPath);
      if (!stats.isFile()) {
        return fail(`Not a file: ${args.path}`);
      }

      const original = await fsp.readFile(resolvedPath, "utf-8");
      const replacement = args.new_text;
      let updated = original;

      if (args.old_text.length === 0) {
        if (original.endsWith("\n")) {
          updated = `${original}${replacement}`;
        } else {
          updated = `${original}\n${replacement}`;
        }
      } else {
        const occurrences = original.split(args.old_text).length - 1;

        if (occurrences === 0) {
          return fail(`Text not found in file: ${args.old_text}`);
        }

        if (occurrences > 1 && !args.replace_all) {
          return fail(
            "Text to replace must be unique within the file. Provide a more specific old_text.",
          );
        }

        if (args.replace_all) {
          updated = original.split(args.old_text).join(replacement);
        } else {
          updated = original.replace(args.old_text, replacement);
        }
      }

      if (updated === original) {
        return ok(`file updated: ${resolvedPath} (no changes made)`);
      }

      await fsp.writeFile(resolvedPath, updated, "utf-8");
      return ok(`file updated: ${resolvedPath}`);
    } catch (err) {
      return fail(hasMessage(err) ? err.message : String(err));
    }
  },
});
