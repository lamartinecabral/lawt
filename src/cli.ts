#!/usr/bin/env node
import fsp from "node:fs/promises";
import { Command } from "commander";
import OpenAI from "openai";
import pc from "picocolors";
import pkg from "../package.json" with { type: "json" };
import {
  assertModel,
  loadSystemPrompt,
  parseReasoningEffort,
  parseToolset,
} from "./cli.helpers.ts";
import { loadProvider, setListCommand } from "./commands/list.ts";
import { setProviderCommand } from "./commands/provider.ts";
import type { GenerateResult } from "./runner/generate.ts";
import { run } from "./runner/index.ts";
import type { Usage } from "./utils/io.ts";
import { finish, printMessages, printUsage } from "./utils/io.ts";
import { Session } from "./utils/session.ts";
import { loadSettings, saveSettings } from "./utils/settings.ts";

const program = new Command();

program
  .name(pkg.name)
  .description(pkg.description)
  .version(pkg.version, "-v, --version")
  .option("-m, --model <model>", "model ID")
  .option("-e, --exec <task_prompt>", "execute one task and exit")
  .option("-t, --think <effort>", "reasoning effort")
  .option("-r, --resume", "resume session")
  .option("-c, --custom", "allow a custom model ID")
  .option(
    "--toolset <value>",
    "the toolset to use (all, essential, terminal, readonly)",
  )
  .option("--temperature <temperature>", "set the temperature for the model")
  .option("--top-p <top_p>", "set the top_p for the model")
  .option("--top-k <top_k>", "set the top_k for the model")
  .action(async (options) => {
    const { model, reasoningEffort, provider, toolset, ...otherSettings } =
      await loadSettings();

    const client = new OpenAI(await loadProvider(provider?.inference));

    const modelId = options.custom
      ? String(options.model ?? model)
      : await assertModel(client, options.model ?? model);

    const systemPrompt = await loadSystemPrompt();

    const session = new Session(
      [{ role: "system", content: systemPrompt }],
      options.resume,
    );

    if (!options.resume && options.exec) {
      session.push({
        role: "user",
        content: options.exec,
      });
    }

    if (options.temperature)
      otherSettings.temperature = parseFloat(options.temperature);
    if (options.topP) otherSettings.top_p = parseFloat(options.topP);
    if (options.topK) otherSettings.top_k = parseFloat(options.topK);

    const thinking =
      options.think === undefined
        ? reasoningEffort
        : parseReasoningEffort(options.think);

    const toolsetValue = parseToolset(options.toolset ?? toolset);

    await saveSettings({
      model: modelId,
      reasoningEffort: thinking,
      toolset: toolsetValue,
    });

    console.log(pc.bgGreen(`LAWT - Local AI With Tools`));
    console.log(pc.dim(`   model: ${modelId}`));
    console.log(pc.dim(`thinking: ${String(thinking)}`));
    if (toolsetValue && toolsetValue !== "all")
      console.log(pc.dim(` toolset: ${toolsetValue}`));

    if (session.resumed) printMessages(session.messages);

    const usage: Usage = {
      total_completion_tokens: 0,
      last_request: undefined,
    };
    let timings: GenerateResult["timings"] = null;

    while (true) {
      const {
        finishReason,
        usage: usageData,
        timings: timingsData,
      } = await run({
        client,
        modelId,
        session,
        reasoningEffort: thinking,
        toolset: toolsetValue ?? "all",
        otherSettings,
      });
      if (usageData) {
        usage.last_request = usageData.last_request;
        usage.total_completion_tokens += Number(
          usageData.total_completion_tokens ?? 0,
        );
      }
      if (timingsData) {
        timings = timingsData;
      }
      if (!options.resume && options.exec && finishReason !== "cancelled") {
        finish();
        process.exit(0);
      }

      if (finishReason === "exit_command") break;
      if (finishReason === "export_command") {
        const filename = `messages-${Date.now()}.json`;
        await fsp.writeFile(
          filename,
          JSON.stringify(session.messages, null, 2),
          "utf-8",
        );
        console.log(pc.green(`Messages exported to ${filename}`));
      }
      if (finishReason === "export_toolcalls_command") {
        const filename = `toolcalls-${Date.now()}.txt`;
        await fsp.writeFile(
          filename,
          session.messages
            .filter((a): a is OpenAI.ChatCompletionAssistantMessageParam => {
              return a.role === "assistant";
            })
            .flatMap((a) => a.tool_calls)
            .filter((a): a is OpenAI.ChatCompletionMessageFunctionToolCall => {
              return !!a && a.type === "function";
            })
            .map((a) => a.function)
            .map((a) => `${a.name}(${a.arguments})`)
            .join("\n"),
          "utf-8",
        );
        console.log(pc.green(`Tool calls exported to ${filename}`));
      }
      if (finishReason === "usage_command") {
        const success = printUsage(usage);
        if (!success) {
          console.log(pc.dim("No usage data available for this session."));
        }
      }
      if (finishReason === "timings_command") {
        if (timings) {
          console.log(pc.dim(JSON.stringify(timings, null, 2)));
        } else {
          console.log(pc.dim("No timings data available for this session."));
        }
      }
    }

    console.log(pc.dim("\nGoodbye!"));
    printUsage(usage, true);
    finish();
  });

setListCommand(program);

setProviderCommand(program);

program.parse();
