import fsp from "node:fs/promises";
import path from "node:path";
import z from "zod";
import { hasMessage } from "../utils/index.ts";
import { fail, getResolvedPath, ok, tool } from "./utils.ts";

export const write_file = tool({
  name: "write_file",
  description: "Write text content to a file.",
  schema: z.object({
    path: z.string().describe("The relative path to the file to write."),
    content: z.string().describe("The content to write to the file."),
  }),
  async execute(args) {
    try {
      const resolvedPath = getResolvedPath(args.path);
      let fileExists = false;

      try {
        await fsp.stat(resolvedPath);
        fileExists = true;
      } catch (err) {
        if (!(err instanceof Error && "code" in err && err.code === "ENOENT")) {
          return fail(String(err));
        }
      }

      const directory = path.dirname(resolvedPath);
      await fsp.mkdir(directory, { recursive: true });
      await fsp.writeFile(resolvedPath, args.content, "utf-8");
      const relativePath = path.relative(process.cwd(), resolvedPath);

      return ok(
        `file ${fileExists ? "overwritten" : "created"}: ${relativePath}`,
      );
    } catch (err) {
      return fail(hasMessage(err) ? err.message : String(err));
    }
  },
});
