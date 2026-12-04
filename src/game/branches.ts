// SPDX-License-Identifier: AGPL-3.0-or-later
// Branching / time travel. After every turn a checkpoint is recorded on the current
// branch (engine state without events + memory/lorebook). Going back to an earlier
// turn creates a new branch from that checkpoint; the old branch stays and can be
// switched back to. Events are stored once per branch; checkpoints keep a count. Pure.

import type { State } from "@waidrin/engine";
import { makeId } from "./text";
import type { Branch, Checkpoint, GameExtrasData, Timeline } from "./types";

export const DEFAULT_MAX_CHECKPOINTS = 60;

/** Extras that belong to a point in time (the rest — cards, images, style — are global to the game). */
const TIMED_EXTRAS = ["memory", "lorebook", "turn", "lastConsolidationTurn", "consolidatedEventIndex", "scenesProcessed", "consolidations", "loreTimers"] as const;

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function engineLite(engine: State): Record<string, unknown> {
  const { events: _events, ...rest } = engine as unknown as Record<string, unknown>;
  return clone({ ...rest, apiKey: "" });
}

function extrasLite(extras: GameExtrasData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of TIMED_EXTRAS) out[k] = extras[k];
  return clone(out);
}

export function newTimeline(name = "Main"): Timeline {
  const id = makeId("b");
  return { version: 1, currentBranchId: id, branches: [{ id, name, parentId: null, forkIndex: null, createdAt: Date.now(), events: [], checkpoints: [] }] };
}

export function currentBranch(t: Timeline): Branch {
  const b = t.branches.find((x) => x.id === t.currentBranchId);
  if (!b) throw new Error("Current branch missing");
  return b;
}

const replaceBranch = (t: Timeline, b: Branch): Timeline => ({ ...t, branches: t.branches.map((x) => (x.id === b.id ? b : x)) });

/** Records the live game as a new checkpoint on the current branch. */
export function recordCheckpoint(
  timeline: Timeline | undefined,
  engine: State,
  extras: GameExtrasData,
  label: string,
  max = DEFAULT_MAX_CHECKPOINTS,
  defaultName = "Main",
): Timeline {
  const t = timeline ?? newTimeline(defaultName);
  const b = currentBranch(t);
  const cp: Checkpoint = {
    turn: extras.turn,
    eventCount: engine.events.length,
    label,
    at: Date.now(),
    engine: engineLite(engine),
    extras: extrasLite(extras),
  };
  // Re-recording the same point (e.g. after a failed consolidation) replaces it.
  const previous = b.checkpoints.filter((c) => c.eventCount < cp.eventCount);
  let checkpoints = [...previous, cp];
  if (checkpoints.length > max) checkpoints = checkpoints.slice(checkpoints.length - max);
  return replaceBranch(t, { ...b, events: clone(engine.events), checkpoints });
}

export interface Restore {
  engine: State;
  extras: Partial<GameExtrasData>;
}

function restoreFrom(branch: Branch, cp: Checkpoint): Restore {
  return {
    engine: { ...(clone(cp.engine) as unknown as State), events: clone(branch.events.slice(0, cp.eventCount)) as State["events"] },
    extras: clone(cp.extras) as Partial<GameExtrasData>,
  };
}

/** Last checkpoint before the event at `eventIndex` (i.e. the state before that action). */
export function checkpointBeforeEvent(branch: Branch, eventIndex: number): number {
  let found = -1;
  branch.checkpoints.forEach((c, i) => {
    if (c.eventCount <= eventIndex) found = i;
  });
  return found;
}

/** Goes back to checkpoint `index` of the current branch, starting a new branch there. */
export function forkAt(timeline: Timeline, index: number, name: string): { timeline: Timeline; restore: Restore } {
  const parent = currentBranch(timeline);
  const cp = parent.checkpoints[index];
  if (!cp) throw new Error("That turn is no longer stored");
  const branch: Branch = {
    id: makeId("b"),
    name,
    parentId: parent.id,
    forkIndex: index,
    createdAt: Date.now(),
    events: clone(parent.events.slice(0, cp.eventCount)),
    checkpoints: clone(parent.checkpoints.slice(0, index + 1)),
  };
  return {
    timeline: { ...timeline, currentBranchId: branch.id, branches: [...timeline.branches, branch] },
    restore: restoreFrom(branch, cp),
  };
}

/** Switches to another branch and returns its latest point. */
export function switchBranch(timeline: Timeline, branchId: string): { timeline: Timeline; restore: Restore } {
  const target = timeline.branches.find((b) => b.id === branchId);
  if (!target) throw new Error("Branch not found");
  const cp = target.checkpoints.at(-1);
  if (!cp) throw new Error("This branch has no saved turns");
  return { timeline: { ...timeline, currentBranchId: branchId }, restore: restoreFrom(target, cp) };
}

export function renameBranch(timeline: Timeline, branchId: string, name: string): Timeline {
  const clean = name.trim();
  if (!clean) return timeline;
  return { ...timeline, branches: timeline.branches.map((b) => (b.id === branchId ? { ...b, name: clean } : b)) };
}

/** Deletes a branch (not the current one); its children are re-attached to its parent. */
export function deleteBranch(timeline: Timeline, branchId: string): Timeline {
  if (branchId === timeline.currentBranchId) throw new Error("The current branch cannot be deleted");
  const gone = timeline.branches.find((b) => b.id === branchId);
  if (!gone) return timeline;
  return {
    ...timeline,
    branches: timeline.branches
      .filter((b) => b.id !== branchId)
      .map((b) => (b.parentId === branchId ? { ...b, parentId: gone.parentId } : b)),
  };
}

/** Branches in tree order with their depth (for display). */
export function branchTree(timeline: Timeline): { branch: Branch; depth: number }[] {
  const out: { branch: Branch; depth: number }[] = [];
  const ids = new Set(timeline.branches.map((b) => b.id));
  const visit = (parentId: string | null, depth: number) => {
    for (const b of timeline.branches.filter((x) => (parentId === null ? x.parentId === null || !ids.has(x.parentId) : x.parentId === parentId))) {
      out.push({ branch: b, depth });
      visit(b.id, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}
