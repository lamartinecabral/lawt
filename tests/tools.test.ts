import assert from "node:assert";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { executeToolCall, toolsToOpenAIFormat } from "../src/tools/index.ts";

const originalCwd = process.cwd();
const originalHome = process.env.HOME;

let workspaceDir = "";
let homeDir = "";
let outsideDir = "";

function expectSuccess(result: Awaited<ReturnType<typeof executeToolCall>>) {
  assert.partialDeepStrictEqual(result.result, { success: true });
  if (!result.result.success) {
    throw new Error(`Expected success, got failure: ${result.result.error}`);
  }
  return result.result.data;
}

function expectFailure(result: Awaited<ReturnType<typeof executeToolCall>>) {
  assert.partialDeepStrictEqual(result.result, { success: false });
  if (result.result.success) {
    throw new Error("Expected failure, got success");
  }
  return result.result.error;
}

function createPdf(pageTexts: string[]) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageTexts.map((_, index) => `${3 + index * 2} 0 R`).join(" ")}] /Count ${pageTexts.length} >>`,
  ];

  for (let index = 0; index < pageTexts.length; index++) {
    const pageNumber = 3 + index * 2;
    const contentNumber = pageNumber + 1;
    const stream = `BT /F1 18 Tf 20 50 Td (${pageTexts[index]}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /Font << /F1 ${3 + pageTexts.length * 2} 0 R >> >> /Contents ${contentNumber} 0 R >>`,
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    );
  }
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 0; index < objects.length; index++) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return pdf;
}

describe("tool registry", () => {
  beforeEach(async () => {
    workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "lawt-tools-"));
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), "lawt-home-"));
    outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), "lawt-outside-"));
    process.chdir(workspaceDir);
    process.env.HOME = homeDir;
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    if (originalHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = originalHome;
    }
    if (workspaceDir) {
      await fs.rm(workspaceDir, { recursive: true, force: true });
    }
    if (homeDir) {
      await fs.rm(homeDir, { recursive: true, force: true });
    }
    if (outsideDir) {
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });

  it("exports the active tool set", async () => {
    const tools = await toolsToOpenAIFormat();
    assert.deepStrictEqual(
      tools.map((tool) => tool.function.name).sort(),
      [
        "list_directory",
        "read_file",
        "view_image",
        "load_pdf",
        "write_file",
        "replace_string_in_file",
        "file_search",
        "grep_search",
        "run_shell_command",
        "web_search",
        "fetch_page_content",
      ].sort(),
    );
  });

  it("extracts PDF text with read_file and loads PDF pages with load_pdf", async () => {
    await fs.writeFile(
      path.join(workspaceDir, "example.pdf"),
      createPdf(["First page", "Second page"]),
    );

    const read = await executeToolCall("read_file", { path: "example.pdf" });
    assert.ok(expectSuccess(read).includes("First page"));
    assert.ok(expectSuccess(read).includes("Second page"));

    const rendered = await executeToolCall("load_pdf", {
      path: "example.pdf",
      page: 2,
      mode: "render",
    });
    assert.ok(expectSuccess(rendered).includes("Rendered page 2 of 2"));
    assert.ok(rendered.result.success);
    assert.strictEqual(rendered.result.image?.mimeType, "image/png");
    assert.strictEqual(
      Buffer.from(rendered.result.image?.base64 ?? "", "base64")
        .subarray(0, 8)
        .toString("hex"),
      "89504e470d0a1a0a",
    );

    const firstPage = await executeToolCall("load_pdf", {
      path: "example.pdf",
      page: 1,
      mode: "render",
    });
    assert.ok(expectSuccess(firstPage).includes("Rendered page 1 of 2"));

    const secondPage = await executeToolCall("load_pdf", {
      path: "example.pdf",
      page: 2,
      mode: "render",
    });
    assert.ok(expectSuccess(secondPage).includes("Rendered page 2 of 2"));

    const outOfRangePage = await executeToolCall("load_pdf", {
      path: "example.pdf",
      page: 3,
      mode: "render",
    });
    assert.ok(expectFailure(outOfRangePage).includes("Page 3 is out of range"));

    const extractedPage = await executeToolCall("load_pdf", {
      path: "example.pdf",
      page: 2,
    });
    assert.ok(expectSuccess(extractedPage).includes("Second page"));
    assert.ok(extractedPage.result.success);
    assert.strictEqual(extractedPage.result.image, undefined);
  });

  it("loads image files with view_image and rejects them in read_file", async () => {
    const image = createCanvas(2, 2).toBuffer("image/png");
    await fs.writeFile(path.join(workspaceDir, "sample.png"), image);

    const viewed = await executeToolCall("view_image", { path: "sample.png" });
    assert.ok(expectSuccess(viewed).includes("image/png"));

    const read = await executeToolCall("read_file", { path: "sample.png" });
    assert.ok(expectFailure(read).includes("Use view_image"));

    await fs.writeFile(
      path.join(workspaceDir, "binary.dat"),
      Buffer.from([0xff]),
    );
    const binary = await executeToolCall("read_file", { path: "binary.dat" });
    assert.ok(expectFailure(binary).includes("Not a text file"));
  });

  it("searches file contents with grep_search", async () => {
    await executeToolCall("write_file", {
      path: "notes/example.txt",
      content: "alpha\nbeta\ngamma\n",
    });

    const result = await executeToolCall("grep_search", {
      query: "beta",
      isRegexp: false,
      includePattern: "notes/**",
    });

    assert.ok(expectSuccess(result).includes("notes/example.txt:2:beta"));
  });

  it("can create, update, read, and search files inside the workspace", async () => {
    const created = await executeToolCall("write_file", {
      path: "notes/example.txt",
      content: "alpha\nbeta\ngamma\n",
    });

    expectSuccess(created);
    await fs
      .readFile(path.join(workspaceDir, "notes/example.txt"), "utf-8")
      .then((content) => {
        assert.strictEqual(content, "alpha\nbeta\ngamma\n");
      });

    const updated = await executeToolCall("replace_string_in_file", {
      path: "notes/example.txt",
      old_text: "beta",
      new_text: "beta-updated",
    });

    expectSuccess(updated);

    const read = await executeToolCall("read_file", {
      path: "notes/example.txt",
      start_line: 1,
      end_line: 3,
    });

    assert.strictEqual(expectSuccess(read), "alpha\nbeta-updated\ngamma");

    const listing = await executeToolCall("list_directory", { path: "notes" });
    assert.strictEqual(expectSuccess(listing), "example.txt");

    const files = await executeToolCall("file_search", {
      query: "notes/**/*.txt",
    });
    assert.strictEqual(expectSuccess(files), "notes/example.txt");

    const grep = await executeToolCall("grep_search", {
      query: "beta-updated",
      isRegexp: false,
      includePattern: "notes/**",
    });

    assert.strictEqual(expectSuccess(grep), "notes/example.txt:2:beta-updated");
  });

  it("executes shell commands in the current workspace", async () => {
    const result = await executeToolCall("run_shell_command", {
      command: "printf 'hello from shell'",
    });

    assert.strictEqual(expectSuccess(result), "hello from shell");
  });

  it("rejects paths that lexically escape the workspace", async () => {
    const result = await executeToolCall("read_file", {
      path: "../outside.txt",
      start_line: 1,
      end_line: 1,
    });

    assert.ok(expectFailure(result).includes("outside the workspace"));
  });

  it("rejects paths that escape the workspace through symlinks", async () => {
    await fs.writeFile(path.join(outsideDir, "secret.txt"), "secret");
    await fs.symlink(outsideDir, path.join(workspaceDir, "linked"), "dir");

    const result = await executeToolCall("read_file", {
      path: "linked/secret.txt",
      start_line: 1,
      end_line: 1,
    });

    assert.ok(expectFailure(result).includes("outside the workspace"));
  });
});
