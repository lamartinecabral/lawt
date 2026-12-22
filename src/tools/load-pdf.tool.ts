import fsp from "node:fs/promises";
import path from "node:path";
import z from "zod";
import { hasMessage } from "../utils/index.ts";
import {
  extractPdfPageText,
  fail,
  getResolvedPath,
  ok,
  okWithImage,
  renderPdfPage,
  tool,
} from "./utils.ts";

export const load_pdf = tool({
  name: "load_pdf",
  description: "Load a PDF page as text or render it as an image.",
  schema: z.object({
    path: z.string().describe("The relative path of the PDF to load."),
    page: z.number().describe("The 1-indexed PDF page to load."),
    mode: z
      .enum(["text", "render"])
      .optional()
      .describe("Choose text extraction or image rendering. Defaults to text."),
  }),
  async execute(args) {
    try {
      const resolvedPath = getResolvedPath(args.path);
      const stats = await fsp.stat(resolvedPath);

      if (!stats.isFile()) {
        return fail(`Not a file: ${args.path}`);
      }

      if (path.extname(resolvedPath).toLowerCase() !== ".pdf") {
        return fail(`Not a PDF file: ${args.path}`);
      }

      const content = await fsp.readFile(resolvedPath);

      if (args.mode !== "render") {
        const { text, pageCount } = await extractPdfPageText(
          content,
          args.page,
        );
        return ok(
          `Extracted text from page ${args.page} of ${pageCount} from ${args.path}\n\n${text}`,
        );
      }

      const rendered = await renderPdfPage(content, args.page);

      return okWithImage(
        `Rendered page ${args.page} of ${rendered.pageCount} from ${args.path} as PNG.`,
        { mimeType: "image/png", base64: rendered.base64 },
      );
    } catch (err) {
      return fail(hasMessage(err) ? err.message : String(err));
    }
  },
});
