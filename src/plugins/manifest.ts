// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6 plugins / extensions (pure). A plugin is a DECLARATIVE JSON manifest — no code is ever
// run, nothing native. It can add:
//   - prompt hooks: text added to the narration prompt (game) and/or the Chat / Agent system prompt
//   - commands: "/name args" typed in the game or chat input expands to a template
//   - panels: read-only text pages shown in ☰ → Plugins (with a few safe placeholders)
// Imported plugins start DISABLED; enabling one shows a warning that must be confirmed.
//
// Manifest (format "waidrin-plugin", version 1):
// {
//   "format": "waidrin-plugin", "formatVersion": 1,
//   "id": "recap", "name": "Recap", "version": "1.0.0", "author": "…", "description": "…",
//   "hooks": { "narration": "…", "chat": "…" },
//   "commands": [{ "name": "recap", "description": "…", "template": "Summarise the story so far. {{args}}", "target": "both" }],
//   "panels": [{ "id": "help", "title": "Help", "content": "World: {{world}} — turn {{turn}}" }]
// }
// Placeholders: {{args}} (commands), {{world}}, {{protagonist}}, {{location}}, {{turn}}, {{user}}.

export const PLUGIN_FORMAT = "waidrin-plugin";
export const PLUGIN_VERSION = 1;

export type CommandTarget = "game" | "chat" | "both";

export interface PluginCommand {
  name: string;
  description: string;
  template: string;
  target: CommandTarget;
}

export interface PluginPanel {
  id: string;
  title: string;
  content: string;
}

export interface Plugin {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  hooks: { narration?: string; chat?: string };
  commands: PluginCommand[];
  panels: PluginPanel[];
  enabled: boolean;
  /** When the user confirmed the warning (0 = never). */
  confirmedAt: number;
  installedAt: number;
}

const LIMITS = { hook: 2000, template: 1500, panel: 6000, commands: 12, panels: 6, name: 60, desc: 300 };

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const slug = (v: unknown) =>
  str(v, 40)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Validates a manifest (object or JSON text). Throws a readable error. Always disabled. */
export function parsePlugin(input: unknown, now = Date.now()): Plugin {
  let raw = input;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw.replace(/^\uFEFF/, ""));
    } catch {
      throw new Error("The plugin is not valid JSON");
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("The plugin must be a JSON object");
  const o = raw as Record<string, unknown>;
  if (o.format !== PLUGIN_FORMAT) throw new Error(`Not a Waidrin plugin (format must be "${PLUGIN_FORMAT}")`);
  if (typeof o.formatVersion === "number" && o.formatVersion > PLUGIN_VERSION) throw new Error("This plugin needs a newer version of the app");
  // Anything that looks like code is refused: plugins are declarative only.
  for (const key of ["code", "script", "js", "implementation", "native", "url", "endpoint"]) {
    if (key in o) throw new Error(`Plugins cannot contain "${key}" (no code, no network)`);
  }
  const id = slug(o.id);
  const name = str(o.name, LIMITS.name);
  if (!id || !name) throw new Error("The plugin needs an id and a name");
  const hooksRaw = (o.hooks && typeof o.hooks === "object" ? o.hooks : {}) as Record<string, unknown>;
  const hooks: Plugin["hooks"] = {};
  const narration = str(hooksRaw.narration, LIMITS.hook);
  const chat = str(hooksRaw.chat, LIMITS.hook);
  if (narration) hooks.narration = narration;
  if (chat) hooks.chat = chat;
  const commands: PluginCommand[] = (Array.isArray(o.commands) ? o.commands : [])
    .slice(0, LIMITS.commands)
    .map((c) => {
      const x = (c ?? {}) as Record<string, unknown>;
      const target: CommandTarget = x.target === "game" || x.target === "chat" ? x.target : "both";
      return { name: slug(x.name), description: str(x.description, LIMITS.desc), template: str(x.template, LIMITS.template), target };
    })
    .filter((c) => c.name && c.template);
  const panels: PluginPanel[] = (Array.isArray(o.panels) ? o.panels : [])
    .slice(0, LIMITS.panels)
    .map((p, i) => {
      const x = (p ?? {}) as Record<string, unknown>;
      return { id: slug(x.id) || `panel-${i + 1}`, title: str(x.title, LIMITS.name), content: str(x.content, LIMITS.panel) };
    })
    .filter((p) => p.title && p.content);
  if (!hooks.narration && !hooks.chat && commands.length === 0 && panels.length === 0) throw new Error("The plugin adds nothing (no hooks, commands or panels)");
  return {
    id,
    name,
    version: str(o.version, 20) || "1.0.0",
    author: str(o.author, LIMITS.name),
    description: str(o.description, LIMITS.desc),
    hooks,
    commands,
    panels,
    enabled: false,
    confirmedAt: 0,
    installedAt: now,
  };
}

/** Installs / updates a plugin by id. An update is disabled again (it may have changed). */
export function installPlugin(list: Plugin[], p: Plugin): Plugin[] {
  return [...list.filter((x) => x.id !== p.id), { ...p, enabled: false, confirmedAt: 0 }];
}

export const pluginActive = (p: Plugin) => p.enabled && p.confirmedAt > 0;

export interface PluginContext {
  world?: string;
  protagonist?: string;
  location?: string;
  turn?: number;
  user?: string;
  args?: string;
}

/** Fills the safe placeholders; unknown ones are left as they are. */
export function fillTemplate(text: string, ctx: PluginContext): string {
  return text.replace(/\{\{\s*(args|world|protagonist|location|turn|user)\s*\}\}/g, (_m, key: keyof PluginContext) => String(ctx[key] ?? ""));
}

/** Text added to a prompt by the active plugins (each block labelled). */
export function pluginPromptText(list: Plugin[], where: "narration" | "chat", ctx: PluginContext = {}): string {
  return list
    .filter(pluginActive)
    .map((p) => (p.hooks[where] ? `[${p.name}]\n${fillTemplate(p.hooks[where] as string, ctx)}` : ""))
    .filter(Boolean)
    .join("\n\n");
}

/** "/name args" → the command's text, or null when it is not an active plugin command. */
export function expandCommand(list: Plugin[], input: string, where: "game" | "chat", ctx: PluginContext = {}): string | null {
  const m = input.trim().match(/^\/([a-z0-9_-]+)(?:\s+([\s\S]*))?$/i);
  if (!m) return null;
  const name = m[1].toLowerCase();
  for (const p of list.filter(pluginActive)) {
    const c = p.commands.find((x) => x.name === name && (x.target === "both" || x.target === where));
    if (c) return fillTemplate(c.template, { ...ctx, args: (m[2] ?? "").trim() });
  }
  return null;
}

/** Commands available in a place (for the autocomplete hint). */
export function availableCommands(list: Plugin[], where: "game" | "chat"): { plugin: string; command: PluginCommand }[] {
  return list.filter(pluginActive).flatMap((p) => p.commands.filter((c) => c.target === "both" || c.target === where).map((command) => ({ plugin: p.name, command })));
}
