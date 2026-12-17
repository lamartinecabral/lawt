import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import type z from "zod";
import { ellipsis } from "../utils/index.ts";

export const TOOL_OUTPUT_LIMIT = 10000;

export const imageMimeTypes: Record<string, string> = {
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

const withPdfDocument = async <T>(
  content: Buffer,
  callback: (document: pdfjs.PDFDocumentProxy) => Promise<T>,
) => {
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(content),
    useSystemFonts: true,
  });

  try {
    return await callback(await loadingTask.promise);
  } finally {
    await loadingTask.destroy();
  }
};

const extractPageText = async (
  document: pdfjs.PDFDocumentProxy,
  pageNumber: number,
) => {
  const page = await document.getPage(pageNumber);
  const textContent = await page.getTextContent();
  return textContent.items
    .filter((item) => "str" in item)
    .map((item) => `${item.str}${item.hasEOL ? "\n" : " "}`)
    .join("");
};

export async function extractPdfText(content: Buffer) {
  return withPdfDocument(content, async (document) => {
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const pageText = await extractPageText(document, pageNumber);
      pages.push(pageText);
    }
    return pages.join("\n");
  });
}

export async function extractPdfPageText(content: Buffer, pageNumber: number) {
  return withPdfDocument(content, async (document) => {
    if (pageNumber > document.numPages) {
      throw new Error(
        `Page ${pageNumber} is out of range. This PDF has ${document.numPages} pages.`,
      );
    }
    const pageText = await extractPageText(document, pageNumber);
    return { text: pageText, pageCount: document.numPages };
  });
}

export async function renderPdfPage(content: Buffer, pageNumber: number) {
  return withPdfDocument(content, async (document) => {
    if (pageNumber > document.numPages) {
      throw new Error(
        `Page ${pageNumber} is out of range. This PDF has ${document.numPages} pages.`,
      );
    }

    const page = await document.getPage(pageNumber);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = 1600 / Math.max(baseViewport.width, baseViewport.height);
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(
      Math.ceil(viewport.width),
      Math.ceil(viewport.height),
    );

    await page.render({
      canvas: null,
      canvasContext: canvas.getContext("2d"),
      viewport,
    }).promise;

    return {
      base64: canvas.toBuffer("image/png").toString("base64"),
      pageCount: document.numPages,
    };
  });
}

export type ToolImage = {
  mimeType: string;
  base64: string;
};

export type ToolResult =
  | { success: true; data: string; image?: ToolImage }
  | { success: false; error: string };

export const tool = <T extends z.ZodObject>(params: {
  name: string;
  description: string;
  schema: T;
  execute: (_args: z.infer<T>) => Promise<ToolResult>;
}) => params;

export function getResolvedPath(unresolvedPath = "") {
  const requestedPath = unresolvedPath || ".";
  const resolvedPath = path.isAbsolute(requestedPath)
    ? path.resolve(requestedPath)
    : path.resolve(process.cwd(), requestedPath);

  const relative = path.relative(process.cwd(), resolvedPath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Path is outside the workspace: ${unresolvedPath}`);
  }

  const workspacePath = fs.realpathSync(process.cwd());
  const realPath = resolveExistingPath(resolvedPath);
  const realRelative = path.relative(workspacePath, realPath);
  if (realRelative.startsWith("..") || path.isAbsolute(realRelative)) {
    throw new Error(`Path is outside the workspace: ${unresolvedPath}`);
  }

  return realPath;
}

function resolveExistingPath(targetPath: string) {
  const missingParts: string[] = [];
  let currentPath = targetPath;

  while (true) {
    try {
      fs.lstatSync(currentPath);
    } catch (err) {
      if (!(err instanceof Error && "code" in err && err.code === "ENOENT")) {
        throw err;
      }

      const parentPath = path.dirname(currentPath);
      if (parentPath === currentPath)
        throw new Error("Unable to resolve path.");
      missingParts.unshift(path.basename(currentPath));
      currentPath = parentPath;
      continue;
    }

    return path.join(fs.realpathSync(currentPath), ...missingParts);
  }
}

export function ok(data: string, limit: number = TOOL_OUTPUT_LIMIT) {
  return { success: true as const, data: truncate(data, limit) };
}

export function okWithImage(data: string, image: ToolImage) {
  return { success: true as const, data, image };
}

export function fail(error: string) {
  return { success: false as const, error };
}

export function runCommand(command: string, args: string[] = []) {
  return new Promise<{
    stdout: string;
    stderr: string;
    code: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      shell: true,
      timeout: 15000,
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

const truncate = (str = "", len = 300) => {
  if (str.length > len) {
    return `${ellipsis(str, len)} ${str.length - len} chars truncated`;
  }
  return str;
};
