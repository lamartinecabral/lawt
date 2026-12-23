# LAWT Project Description

LAWT stands for **Local AI With Tools**. It is a compact terminal agent for OpenAI-compatible chat completion APIs. The user talks to a model in an interactive CLI, and the model can request tools to inspect or change files in the current workspace, execute shell commands, and search or fetch web content.

The project favors a small, readable implementation that can be understood and adapted. It is built with TypeScript for Node.js and uses the OpenAI JavaScript client for the model API. Tool input schemas are defined with Zod and exposed to the model as function tools.

## Requirements and installation

- Node.js 24 or newer.
- An OpenAI-compatible API endpoint that supports chat completions and tool calls. Llama at `http://localhost:9931/v1` is the default.

Install and link the CLI from a checkout:

```bash
npm install
npm run install:lawt
```

The `lawt` executable is then available in the shell. List provider models with `lawt list`, select one with `lawt --model <model-id>`, and start a one-off task with `lawt --model <model-id> --exec "<task>"`. Run `lawt --help` to see all CLI flags.

## Main features

### Interactive and one-off tasks

Without `--exec`, LAWT runs an interactive prompt loop. Text and reasoning supplied by the provider appear as they are generated. When the model requests a tool, LAWT runs it and adds the result to the conversation, then continues the exchange until the model responds without another tool call.

With `--exec <task>`, the prompt is sent immediately and the process exits after the task completes. Command-line options also include:

- `--model <model>` (`-m`) selects a model. The selected model and reasoning effort are saved in `~/.lawt/settings.json`.
- `--custom` (`-c`) allows a model ID without checking it against the provider's model list.
- `--think <effort>` (`-t`) sets the reasoning effort sent to the provider. Use `null` to set the `reasoning_effort` request field to `null`.
- `--toolset <name>` selects the tools made available to the model. The selected toolset is saved in `~/.lawt/settings.json`; see [Toolsets](#toolsets).
- `--resume` (`-r`) loads the saved conversation for the current working directory.
- `--temperature <number>` and `--top-p <number>` pass sampling settings to the chat completion request.
- `--top-k <number>` passes a `top_k` sampling setting to the chat completion request.

Interactive commands are `/exit` and `/quit` to leave, `/usage` to show token usage, and `/timings` to show timing data from the latest response. `/export` saves the conversation to a timestamped JSON file in the current directory; `/export toolcalls` saves the session's tool calls to a timestamped text file. To enter a multi-line prompt, enter `"""` on a line by itself, type the prompt, and close it with another `"""`. Escape cancels an in-progress response; Ctrl+C cancels the response or exits when idle.

### Workspace tools

The model can call these built-in tools when they are included in the selected toolset:

| Tool                     | Purpose                                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------------------------- |
| `list_directory`         | List files and subdirectories at a workspace path.                                                    |
| `read_file`              | Read text by line range or extract text from a PDF.                                                   |
| `view_image`             | Load an image as visual input.                                                                        |
| `load_pdf`               | Extract text from or render a specified PDF page.                                                     |
| `write_file`             | Create a file and parent directories, or overwrite an existing file.                                  |
| `replace_string_in_file` | Replace an exact string, append text when `old_text` is empty, or replace all matches when requested. |
| `file_search`            | Find files by glob pattern.                                                                           |
| `grep_search`            | Search file contents with a literal string or regular expression.                                     |
| `run_shell_command`      | Run a shell command from the current working directory (15-second default timeout).                   |
| `web_search`             | Search the live web.                                                                                  |
| `fetch_page_content`     | Fetch a URL and extract its page text.                                                                |

File tools resolve paths against the current working directory and reject paths that resolve outside it. Shell commands run from that directory; the model may request a different timeout in milliseconds. Successful tool output is limited to 10,000 characters before being passed back to the model.

### Toolsets

The `--toolset` option, or the `toolset` setting in `~/.lawt/settings.json`, chooses which tools are offered to the model. The default is `all`.

| Toolset     | Tools included                                                                                  |
| ----------- | ----------------------------------------------------------------------------------------------- |
| `all`       | All built-in tools.                                                                             |
| `essential` | File listing and reading, file search, file editing, and shell commands.                        |
| `terminal`  | File editing and shell commands.                                                                |
| `readonly`  | File listing and reading, file search, web search and fetching, PDF reading, and image viewing. |

For example, `lawt --toolset readonly` starts a session with the read-only set. The option is saved as the default for subsequent runs; choosing `all` restores access to the full toolset.

### Conversation persistence

Sessions are stored as JSON Lines under `~/.lawt/sessions/`, with a separate file keyed by the resolved current working directory. They are saved as the assistant responds, and `--resume` reloads the conversation associated with the directory where LAWT was launched. Settings are stored in `~/.lawt/settings.json`.

### System prompt customization

By default, the system prompt is `You are an assistant with access to tools.` LAWT replaces it with the contents of the first non-empty prompt file it finds, checking `./AGENTS.md` first and then `~/.lawt/AGENTS.md`. This lets a project define instructions that apply to its workspace while retaining a personal fallback.

### Provider configuration

The default chat provider is Llama at `http://localhost:9931/v1` with the API key value `llama.app`. Start Llama and install a model; no provider configuration is needed for this default. Manage other inference providers with the CLI:

```bash
lawt provider list
lawt provider add
lawt provider select example
lawt provider delete example
lawt provider select default
```

`provider add` prompts for an ID, base URL, and API key. You can pass the ID as an argument, or supply `--base-url` and `--api-key` to skip those prompts. `provider list` marks the active provider and displays its endpoint without showing API keys. Deleting the selected provider switches the selection back to `default` (Llama). The `default` provider is built in and cannot be deleted.

The commands update the `inference` object in `~/.lawt/providers.json` and the selected ID at `provider.inference` in `~/.lawt/settings.json`, preserving unrelated settings and web-search configuration. API keys written by the CLI are deterministically encrypted with a fixed application password and decrypted when LAWT loads providers. Existing plaintext keys remain readable and are encrypted the next time the CLI saves the provider file. You can also configure providers by editing the files directly:

```json
{
  "inference": {
    "example": {
      "baseURL": "https://api.example.com/v1",
      "apiKey": "your-api-key"
    }
  },
  "webSearch": {
    "exa": { "apiKey": "your-exa-api-key" }
  }
}
```

Save that object in `~/.lawt/providers.json`. Web search is optional and requires an API key for Ollama, Tavily, or Exa. Configure the key as `ollama.apiKey`, `tavily.apiKey`, or `exa.apiKey`. If multiple keys are configured, LAWT uses the first available provider in that order.

```json
{
  "provider": { "inference": "example" }
}
```

Save the selected identifier in `~/.lawt/settings.json` under `provider.inference`.

Each inference entry needs a `baseURL` and `apiKey`. If `settings.provider.inference` is missing, set to `"default"`, names an unknown provider, or selects an entry without both fields, LAWT uses the default Llama provider. Optional web search supports `ollama.apiKey`, `tavily.apiKey`, and `exa.apiKey`; when more than one is set, the provider priority is Ollama, Tavily, then Exa. See the guides for [Llama](./docs/llama.md) and [Ollama](./docs/ollama.md) for provider-specific setup details.

## Development

The repository includes unit tests and Biome/TypeScript checks. Run these from the project directory:

```bash
npm test
npm run lint
npm run typecheck
```
