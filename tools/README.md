# Agent tools (Chat / Agente)

Tools for the **Chat / Agente** mode of Waidrin Mobile. They are installed separately,
from the app (**Menu → Herramientas / Tools**): from a file, from a URL, or from the
bundled examples in this folder. Each tool can be switched on/off.

## Examples in this folder

| File | Tool | Type | Network |
|---|---|---|---|
| `calculator.json` | `calculator` – exact arithmetic (+ − × ÷ % ^, sqrt, sin…) | JavaScript | no |
| `datetime.json` | `current_datetime` – phone date/time and time zone | JavaScript | no |
| `fetch-url.json` | `fetch_url` – download a web page as plain text | HTTP | yes |
| `wikipedia.json` | `wikipedia_summary` – introduction of a Wikipedia article | HTTP | yes |

## Format

A single tool (`waidrin-tool/1`):

```json
{
  "format": "waidrin-tool/1",
  "name": "my_tool",
  "title": "My tool",
  "description": "What it does and when the model should use it.",
  "version": "1.0.0",
  "author": "you",
  "parameters": {
    "type": "object",
    "properties": { "q": { "type": "string", "description": "Search text" } },
    "required": ["q"]
  },
  "network": false,
  "implementation": { "type": "http", "url": "https://example.com/api?q={{q}}" }
}
```

Several tools in one file (`waidrin-tools/1`):

```json
{ "format": "waidrin-tools/1", "tools": [ { "name": "a", "...": "..." }, { "name": "b", "...": "..." } ] }
```

Fields:

- `name` (required): 1–64 letters, digits, `_` or `-`. A tool with the same name replaces the installed one.
- `description` (required): shown to the model; say when to use it.
- `parameters` (required): a JSON Schema object (`"type": "object"`), sent as-is to the model
  (OpenAI `tools` format). Only `required` keys are checked by the app.
- `title`, `version`, `author`: optional, for display.
- `network`: set `true` if a JS tool uses the network (HTTP tools always count as network).
  Network tools ask for confirmation before running (configurable).

### `implementation.type = "http"` – request template

| Field | Default | |
|---|---|---|
| `method` | `GET` | `GET`, `POST`, `PUT`, `PATCH`, `DELETE` |
| `url` | – | must render to `http://` or `https://`. `{{param}}` is URL-encoded, `{{{param}}}` raw |
| `headers` | – | object of strings; placeholders are inserted raw |
| `body` | – | string template; `{{param}}` is JSON-escaped (for use inside `"…"`), `{{{param}}}` raw |
| `resultPath` | – | dotted path into a JSON response, e.g. `data.items.0.title` |
| `stripHtml` | `false` | remove tags/scripts from the response |
| `maxChars` | `4000` | the result given to the model is cut to this (max 50000) |
| `timeoutMs` | `20000` | max 60000 |

### `implementation.type = "js"` – small JavaScript function

```json
"implementation": { "type": "js", "timeoutMs": 2000, "code": ["const x = Number(args.n);", "return x * 2;"] }
```

`code` is the body of a function (a string or an array of lines) that receives `args`
(the model's arguments) and `context` (`{ locale, timeZone }`) and returns a value or a
Promise. Objects are returned to the model as JSON (cut to 8000 characters). Throwing an
error returns `ERROR: …` to the model.

**Security:** JS tools run in the app's JavaScript engine. `fetch`, `XMLHttpRequest`,
`WebSocket`, `require`, `globalThis`, timers, `Function` and the native bridges are hidden
from them, but **this is not a real sandbox** – a malicious tool could still find a way
out. Only install JS tools you trust and read their code (the app shows it). Imported JS
tools start **disabled**. There is no native code in tools.

## How the model calls tools

- **API / LAN** (OpenAI-compatible servers): native `tools` / `tool_calls`.
- **On device (llama.rn)**: `tools` through the model's Jinja chat template (works with
  models whose template supports tools, e.g. Qwen 2.5/3, Llama 3.1+, Mistral, Hermes).
- **JSON fallback** (Tools → Tool calling → JSON, or automatic if native fails): every
  reply is a JSON object `{"action":"call_tool","tool":…,"arguments":{…}}` or
  `{"action":"respond","response":"…"}`, constrained by a JSON schema/grammar.

At most *Max tool calls per message* (default 5) rounds are run; then the model must answer.
