import readline from "node:readline";
import { CancelController, PauseController } from "./index.ts";

export const Pause = new PauseController();
export const Abortables = new CancelController();

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

readline.emitKeypressEvents(process.stdin, rl);

export const finish = () => {
  Pause.resume();
  Abortables.abort();
  rl.close();
};

process.stdin.on("keypress", (_str, key) => {
  if (key.ctrl && key.name === "c") {
    if (Abortables.size) {
      Pause.resume();
      Abortables.abort();
    } else finish();
  }
  if (key.name === "escape") {
    Pause.resume();
    Abortables.abort();
  }
  if (key.name === "space") {
    Pause.toggle();
  }
});

const read = async (rl: readline.Interface): Promise<string> => {
  const cleaners: (() => void)[] = [];
  const lines: string[] = [];
  let lastChunk = "";
  let resolve: (value: string) => void;
  let done = false;
  const end = () => {
    if (!done) done = true;
    cleaners.forEach((clean) => {
      clean();
    });
    resolve(lines.join("\n"));
  };

  const onData = (chunk0: Buffer<ArrayBuffer>) => {
    const text = Buffer.from(chunk0).toString();
    lastChunk = text;
    if (text.endsWith("\r")) done = true;
  };
  process.stdin.on("data", onData);
  cleaners.push(() => process.stdin.off("data", onData));

  (async () => {
    while (!done) {
      const line = String(await new Promise((r) => rl.question("", r)));
      lines.push(
        ...(line.length >= lastChunk.length
          ? [line]
          : // pasted content is captured here
            lastChunk.split("\r").slice(0, -1)),
      );
    }
    end();
  })();

  return new Promise((r) => {
    resolve = r;
  });
};

export const input = async () => {
  const line = await read(rl);

  if (line.trim() === '"""') {
    const lines: string[] = [];
    while (true) {
      const nextLine = await read(rl);
      if (nextLine.trim() === '"""') break;
      lines.push(nextLine);
    }

    return lines.join("\n");
  }

  return line;
};

export const prompt = (message: string): Promise<string> =>
  new Promise<string>((resolve) => rl.question(message, resolve));
