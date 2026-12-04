// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6 advanced agent for Chat / Agent mode (pure parts): persistent task memory per chat,
// a planning tool, and delegation to a sub-agent (one level, fewer steps, no delegation of
// its own). The sub-agent run itself is injected so this file stays testable.

import type { ToolManifest } from "./tools";

export interface AgentTask {
  id: number;
  text: string;
  done: boolean;
  /** Short note of the result / progress. */
  note?: string;
  updatedAt: number;
}

const manifest = (name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolManifest => ({
  name,
  description,
  parameters: { type: "object", properties, required },
  network: false,
  implementation: { type: "js", code: "return null;" },
});

export const AGENT_TOOLS: ToolManifest[] = [
  manifest(
    "task_memory",
    "Your persistent task list for this chat (it survives between messages). op: add (text), done (id, note), update (id, text/note), remove (id), list.",
    {
      op: { type: "string", enum: ["add", "done", "update", "remove", "list"] },
      id: { type: "number", description: "Task id (done / update / remove)" },
      text: { type: "string", description: "Task text (add / update)" },
      note: { type: "string", description: "Result or progress note" },
    },
    ["op"],
  ),
  manifest(
    "make_plan",
    "Write a step-by-step plan for a multi-step request. The steps are added to your task list; then work through them, marking each one done.",
    { steps: { type: "array", items: { type: "string" }, description: "2-8 short steps" } },
    ["steps"],
  ),
  manifest(
    "delegate",
    "Hand a self-contained sub-task to a helper agent that can use the same tools (except delegate). Give it everything it needs; it returns its answer.",
    { task: { type: "string", description: "The sub-task, with all needed context" }, role: { type: "string", description: "Optional specialty, e.g. researcher, critic, translator" } },
    ["task"],
  ),
];

export const isAgentTool = (name: string) => AGENT_TOOLS.some((t) => t.name === name);

const MAX_TASKS = 30;

export function formatTasks(tasks: AgentTask[]): string {
  if (tasks.length === 0) return "(no tasks)";
  return tasks.map((t) => `#${t.id} [${t.done ? "x" : " "}] ${t.text}${t.note ? ` — ${t.note}` : ""}`).join("\n");
}

/** Applies a task_memory / make_plan call. Returns the new list and the text for the model. */
export function applyTaskTool(tasks: AgentTask[], name: string, args: Record<string, unknown>, now = Date.now()): { tasks: AgentTask[]; result: string } {
  const nextId = () => tasks.reduce((m, t) => Math.max(m, t.id), 0) + 1;
  const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
  if (name === "make_plan") {
    const steps = (Array.isArray(args.steps) ? args.steps : []).map((s) => str(s, 200)).filter(Boolean).slice(0, 8);
    if (steps.length === 0) return { tasks, result: "ERROR: no steps" };
    let id = nextId();
    const added = steps.map((text) => ({ id: id++, text, done: false, updatedAt: now }));
    const list = [...tasks, ...added].slice(-MAX_TASKS);
    return { tasks: list, result: `Plan saved:\n${formatTasks(added)}` };
  }
  const op = str(args.op, 10);
  const id = Number(args.id);
  const find = () => tasks.find((t) => t.id === id);
  switch (op) {
    case "add": {
      const text = str(args.text, 200);
      if (!text) return { tasks, result: "ERROR: text is required" };
      const task = { id: nextId(), text, done: false, updatedAt: now };
      return { tasks: [...tasks, task].slice(-MAX_TASKS), result: `Added #${task.id}.` };
    }
    case "done":
    case "update": {
      const t = find();
      if (!t) return { tasks, result: `ERROR: no task #${args.id}` };
      const note = args.note !== undefined ? str(args.note, 300) : t.note;
      const text = op === "update" && args.text !== undefined ? str(args.text, 200) || t.text : t.text;
      const next = tasks.map((x) => (x.id === id ? { ...x, text, note, done: op === "done" ? true : x.done, updatedAt: now } : x));
      return { tasks: next, result: `${op === "done" ? "Done" : "Updated"} #${id}.` };
    }
    case "remove":
      return find() ? { tasks: tasks.filter((t) => t.id !== id), result: `Removed #${id}.` } : { tasks, result: `ERROR: no task #${args.id}` };
    case "list":
      return { tasks, result: formatTasks(tasks) };
    default:
      return { tasks, result: `ERROR: unknown op "${op}"` };
  }
}

/** Part of the system prompt: the agent's working rules and its open tasks. */
export function agentPlusPrompt(tasks: AgentTask[]): string {
  const open = tasks.filter((t) => !t.done);
  return `You are a multi-step agent. For requests that need several steps, call make_plan first, then work through the steps with your tools, marking each one done with task_memory (with a short note of the result). Use delegate for a self-contained sub-task. Keep the user informed briefly and give a final answer when done.
${open.length ? `Your open tasks (from earlier messages):\n${formatTasks(open)}` : "You have no open tasks."}`;
}

export function subAgentPrompt(role: string): string {
  return `You are a helper agent${role.trim() ? ` specialised as ${role.trim().slice(0, 60)}` : ""}. Solve the sub-task you are given using the tools when useful, then answer concisely with the result only (no greetings).`;
}

/** Text returned to the main agent from a sub-agent run. */
export function delegationResult(answer: string): string {
  const t = answer.trim();
  return t ? `Helper agent result:\n${t.slice(0, 4000)}` : "The helper agent returned no answer.";
}
