import fsp from "node:fs/promises";
import path from "node:path";
import z from "zod";
import {
  fail,
  getResolvedPath,
  imageMimeTypes,
  okWithImage,
  renderPdfPage,
  tool,
} from "./utils.ts";

const nextPdfPages = new Map<
  string,
  { signature: string; pageNumber: number }
>();

export const view_image = tool({
  name: "view_image",
  description:
    "Load an image (PNG, JPEG, GIF, or WebP) or render PDF pages as visual input. Repeated calls without a page number advance through the same PDF.",
  schema: z.object({
    path: z.string().describe("The relative path of the image or PDF to view."),
    page: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        "The 1-indexed PDF page to render. If omitted, successive calls for the same PDF advance through its pages, starting at page 1.",
      ),
  }),
  async execute(args) {
    try {
      const resolvedPath = getResolvedPath(args.path);
      const stats = await fsp.stat(resolvedPath);

      if (!stats.isFile()) {
        return fail(`Not a file: ${args.path}`);
      }

      const extension = path.extname(resolvedPath).toLowerCase();
      const content = await fsp.readFile(resolvedPath);
      const mimeType = imageMimeTypes[extension];

      if (mimeType) {
        return okWithImage(
          `Image attached for visual analysis: ${args.path} (${mimeType}, ${content.byteLength} bytes).`,
          { mimeType, base64: content.toString("base64") },
        );
      }

      if (extension === ".pdf") {
        const signature = `${stats.dev}:${stats.ino}:${stats.size}:${stats.mtimeMs}`;
        const savedPage = nextPdfPages.get(resolvedPath);
        const pageNumber =
          args.page ??
          (savedPage?.signature === signature ? savedPage.pageNumber : 1);
        const rendered = await renderPdfPage(content, pageNumber);
        if (args.page === undefined) {
          nextPdfPages.set(resolvedPath, {
            signature,
            pageNumber: pageNumber + 1,
          });
        }
        return okWithImage(
          `Rendered page ${pageNumber} of ${rendered.pageCount} from ${args.path} as PNG.`,
          { mimeType: "image/png", base64: rendered.base64 },
        );
      }

      return fail(`Unsupported image or PDF file: ${args.path}`);
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  },
});
