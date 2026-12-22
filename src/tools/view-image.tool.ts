import fsp from "node:fs/promises";
import path from "node:path";
import z from "zod";
import { hasMessage } from "../utils/index.ts";
import {
  fail,
  getResolvedPath,
  imageMimeTypes,
  okWithImage,
  tool,
} from "./utils.ts";

export const view_image = tool({
  name: "view_image",
  description: "Load an image (PNG, JPEG, GIF, or WebP) as visual input.",
  schema: z.object({
    path: z.string().describe("The relative path of the image to view."),
  }),
  async execute(args) {
    try {
      const resolvedPath = getResolvedPath(args.path);
      const stats = await fsp.stat(resolvedPath);

      if (!stats.isFile()) {
        return fail(`Not a file: ${args.path}`);
      }

      const extension = path.extname(resolvedPath).toLowerCase();
      const mimeType = imageMimeTypes[extension];

      if (mimeType) {
        const content = await fsp.readFile(resolvedPath);
        return okWithImage(
          `Image attached: ${args.path} (${mimeType}, ${content.byteLength} bytes).`,
          { mimeType, base64: content.toString("base64") },
        );
      }

      return fail(`Unsupported image file: ${args.path}`);
    } catch (err) {
      return fail(hasMessage(err) ? err.message : String(err));
    }
  },
});
