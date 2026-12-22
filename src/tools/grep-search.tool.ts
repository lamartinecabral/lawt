import fsp from "node:fs/promises";
import path from "node:path";
import { glob } from "tinyglobby";
import z from "zod";
import { hasMessage } from "../utils/index.ts";
import { fail, getResolvedPath, ok, tool } from "./utils.ts";

export const grep_search = tool({
  name: "grep_search",
  description: "Do a fast text search in the workspace.",
  schema: z.object({
    query: z.string(
      "The case-insensitive pattern to search for in files in the workspace.",
    ),
    isRegexp: z.boolean().describe("Whether the pattern is a regex."),
    includePattern: z
      .string()
      .optional()
      .describe("Search files matching this glob pattern."),
  }),
  async execute(args) {
    try {
      const query = String(args.query ?? "").trim();
      if (!query) {
        return fail("Query must be a non-empty string.");
      }

      let pattern: RegExp;
      try {
        pattern = new RegExp(args.isRegexp ? query : escapeRegExp(query), "i");
      } catch (err) {
        return fail(
          `Invalid search pattern: ${hasMessage(err) ? err.message : String(err)}`,
        );
      }

      const files = await getSearchFiles(args.includePattern);
      const results: { file: string; line: number; text: string }[] = [];

      for (const file of files) {
        try {
          const fullPath = getResolvedPath(file);
          const content = await fsp.readFile(fullPath, "utf-8");
          const lines = content.split(/\r\n|\r|\n/);

          for (let index = 0; index < lines.length; index += 1) {
            const lineText = lines[index] ?? "";
            if (!pattern.test(lineText)) {
              continue;
            }

            results.push({
              file,
              line: index + 1,
              text: lineText.trim(),
            });
          }
        } catch {
          // Skip unreadable files and continue searching the workspace.
        }
      }

      return ok(parseResults(results));
    } catch (err) {
      return fail(hasMessage(err) ? err.message : String(err));
    }
  },
});

function parseResults(results: { file: string; line: number; text: string }[]) {
  return results
    .map((result) => `${result.file}:${result.line}:${result.text}`)
    .join("\n");
}

function normalizeSearchPattern(query) {
  if (path.isAbsolute(query)) {
    const globIndex = findGlobIndex(query);

    if (globIndex === -1) {
      const resolved = getResolvedPath(query);
      return path.relative(process.cwd(), resolved);
    }

    const prefix = query.slice(0, globIndex);
    const remainder = query.slice(globIndex);
    const absolutePrefix = path.resolve(prefix);
    const relativePrefix = path.relative(process.cwd(), absolutePrefix);

    if (relativePrefix.startsWith("..")) {
      throw new Error("Search pattern must remain inside the workspace.");
    }

    const normalizedPrefix = relativePrefix.split(path.sep).join("/");
    return normalizedPrefix ? `${normalizedPrefix}/${remainder}` : remainder;
  }

  const globIndex = findGlobIndex(query);
  const prefix = globIndex === -1 ? query : query.slice(0, globIndex);
  const normalizedPrefix = path.normalize(prefix);

  if (normalizedPrefix.startsWith("..") || path.isAbsolute(normalizedPrefix)) {
    throw new Error("Search pattern must remain inside the workspace.");
  }

  return query;
}

function findGlobIndex(pattern) {
  const special = /[*?[\]{}()]/;
  const match = pattern.match(special);
  return match ? match.index : -1;
}

async function getSearchFiles(includePattern) {
  const query = String(includePattern ?? "**/*").trim() || "**/*";

  if (findGlobIndex(query) === -1) {
    try {
      const resolvedPath = getResolvedPath(query);
      const stats = await fsp.stat(resolvedPath);
      const relativePath = path
        .relative(process.cwd(), resolvedPath)
        .split(path.sep)
        .join("/");

      if (stats.isFile()) {
        return [relativePath];
      }

      if (stats.isDirectory()) {
        const directoryPattern = relativePath ? `${relativePath}/**/*` : "**/*";
        return await glob(directoryPattern, {
          cwd: process.cwd(),
          onlyFiles: true,
          dot: true,
        });
      }
    } catch (err) {
      if (!(err instanceof Error && "code" in err && err.code === "ENOENT")) {
        throw err;
      }
    }
  }

  const normalizedPattern = normalizeSearchPattern(query);
  return await glob(normalizedPattern, {
    cwd: process.cwd(),
    onlyFiles: true,
    dot: true,
  });
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
