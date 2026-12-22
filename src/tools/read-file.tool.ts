import { isUtf8 } from "node:buffer";
import fsp from "node:fs/promises";
import path from "node:path";
import z from "zod";
import { hasMessage } from "../utils/index.ts";
import {
  extractPdfText,
  fail,
  getResolvedPath,
  imageMimeTypes,
  ok,
  TOOL_OUTPUT_LIMIT,
  tool,
} from "./utils.ts";

export const read_file = tool({
  name: "read_file",
  description: "Read the text content of a file.",
  schema: z.object({
    path: z.string().describe("The relative path of the file to read."),
    start_line: z
      .number()
      .optional()
      .describe("The 1-indexed line number where the reading should begin."),
    end_line: z
      .number()
      .optional()
      .describe(
        "The 1-indexed line number where the reading should end (inclusive).",
      ),
  }),
  async execute(args) {
    try {
      const resolvedPath = getResolvedPath(args.path);
      const stats = await fsp.stat(resolvedPath);

      if (!stats.isFile()) {
        return fail(`Not a file: ${args.path}`);
      }

      const content = await fsp.readFile(resolvedPath);
      const extension = path.extname(resolvedPath).toLowerCase();

      if (imageMimeTypes[extension]) {
        return fail(
          `Not a text file: ${args.path}. Use view_image to inspect it.`,
        );
      }

      if (extension !== ".pdf" && (content.includes(0) || !isUtf8(content))) {
        return fail(`Not a text file: ${args.path}.`);
      }

      const text =
        extension === ".pdf"
          ? await extractPdfText(content)
          : content.toString("utf-8");

      let limit: number | undefined;

      if (!args.start_line && !args.end_line) {
        limit = TOOL_OUTPUT_LIMIT;
        if (text.length > limit)
          throw new Error(
            "This file is too large. You should use `start_line` and `end_line` to read only a section of the file.",
          );
      } else {
        limit = 1e9;
      }

      const lines = text.split(/\r\n|\r|\n/);
      const startIndex = (args.start_line ?? 1) - 1;
      const endIndex = Math.min(lines.length, args.end_line ?? lines.length);

      return ok(lines.slice(startIndex, endIndex).join("\n"), limit);
    } catch (err) {
      return fail(hasMessage(err) ? err.message : String(err));
    }
  },
});
