import fsp from "node:fs/promises";
import path from "node:path";
import z from "zod";
import {
  fail,
  getResolvedPath,
  ok,
  okWithImage,
  TOOL_OUTPUT_LIMIT,
  tool,
} from "./utils.ts";

const imageMimeTypes: Record<string, string> = {
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export const read_file = tool({
  name: "read_file",
  description:
    "Read a text file, optionally selecting a 1-indexed line range, or read an image file (PNG, JPEG, GIF, or WebP) as visual input.",
  schema: z.object({
    path: z.string().describe("The relative path of the file to read."),
    start_line: z
      .number()
      .optional()
      .describe(
        "For text files, the 1-indexed line number where reading should begin. Ignored for images.",
      ),
    end_line: z
      .number()
      .optional()
      .describe(
        "For text files, the 1-indexed line number where reading should end (inclusive). Ignored for images.",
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
      const mimeType = imageMimeTypes[path.extname(resolvedPath).toLowerCase()];

      if (mimeType) {
        return okWithImage(
          `Image attached for visual analysis: ${args.path} (${mimeType}, ${content.byteLength} bytes).`,
          { mimeType, base64: content.toString("base64") },
        );
      }

      const text = content.toString("utf-8");

      if (!args.start_line && !args.end_line) {
        if (text.length > TOOL_OUTPUT_LIMIT)
          throw new Error(
            "This file is too large. You should use `start_line` and `end_line` to read only a section of the file.",
          );
      }

      const lines = text.split(/\r\n|\r|\n/);
      const startIndex = (args.start_line ?? 1) - 1;
      const endIndex = Math.min(lines.length, args.end_line ?? lines.length);

      return ok(lines.slice(startIndex, endIndex).join("\n"));
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  },
});
