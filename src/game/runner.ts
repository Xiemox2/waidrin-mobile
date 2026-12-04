// SPDX-License-Identifier: AGPL-3.0-or-later
// Drives Waidrin's state machine for the UI and adds the Phase 2 steps around it:
// prompt extras (memory + lorebook), scene summaries into memory, turn counting and
// automatic / manual memory consolidation, Character Cards.
// v0.5: vector memory (retrieval before a turn, indexing after it), advanced World Info
// (timers, "end" position through getPromptSuffix) and the game-mode tools step.

import { narrationPluginText } from "../plugins/store";
import { applyCompression, buildCompressionPrompt, CompressionSchema, compressionNeeded, dedupeMemory } from "./compression";
import { applyDirectorPlan, buildDirectorPrompt, DirectorSchema, type DirectorReason, directorDue, directorInjection, stripDirectorLeak } from "./director";
import { gameAvatarInstructions } from "../avatar/prompt";
import { getBackend, getState, next, setEngineHooks } from "@waidrin/engine";
import { throttle } from "lodash";
import { activateBackend } from "../backends";
import { getSettings } from "../settings/store";
import { cardToCharacter, cardToLoreEntries } from "./cards";
import { buildConsolidationPrompt, ConsolidationSchema } from "./consolidation";
import { upsertEntry } from "./lorebook";
import { applyConsolidation, buildInjection, buildScanText, captureSceneSummaries, type Lang } from "./memory";
import { type AppStepId, getExtras, logTransition, updateExtras, useRuntime } from "./store";
import i18n from "../i18n";
import { queueAutoImages } from "../images/service";
import { indexCurrentGame, retrieveForTurn } from "../rag/service";
import { gameToolsOn } from "../chat/toolsGate";
import { researchBeforeNarration } from "./gameTools";
import { recordCheckpoint } from "./branches";
import { buildStyleText } from "./style";
import { normalizeForMatch } from "./text";
import type { CharacterCard } from "./types";

export type ProgressFn = (title: string, message: string, tokenCount: number, stepId: AppStepId) => void;

const lang = (): Lang => (getState().language === "es" ? "es" : "en");

export function installEngineHooks(): void {
  setEngineHooks({
    getPromptExtras: (state, promptText) => {
      const settings = getSettings().memory;
      const { ragText, toolNotes } = useRuntime.getState();
      const notes = toolNotes ? `Notes looked up for this turn:\n\n${toolNotes}` : "";
      if (!settings.memoryEnabled && !settings.loreEnabled) {
        useRuntime.setState({ lastInjection: null });
        return [directorFor(promptText), ragText ? `Earlier moments of this story related to what is happening now:\n\n${ragText}` : "", notes].filter(Boolean).join("\n\n");
      }
      const extras = getExtras();
      const injection = buildInjection(extras, settings, state.inputLength, buildScanText(state.events, settings.scanDepth, promptText), { ragText });
      useRuntime.setState({ lastInjection: { ...injection, at: Date.now() } });
      // Sticky / cooldown timers changed: keep them with the game.
      if (JSON.stringify(injection.timers) !== JSON.stringify(extras.loreTimers ?? {})) updateExtras((e) => ({ ...e, loreTimers: injection.timers }));
      return [directorFor(promptText), injection.text, notes].filter(Boolean).join("\n\n");
    },
    // v0.5: World Info entries with position "end" (computed by the getPromptExtras call above).
    getPromptSuffix: () => useRuntime.getState().lastInjection?.endText ?? "",
    getProtagonistOverride: (state) => {
      const extras = getExtras();
      const card = extras.protagonistCardId ? extras.cards.find((c) => c.id === extras.protagonistCardId) : undefined;
      // Gender/race come from the card automatically (race "human"); the description rules.
      return card ? cardToCharacter(card) : null;
    },
    // v0.4: never ask gender/race; a generated protagonist is "human", the model picks the gender.
    getProtagonistDescriptor: () => "human (you choose the gender)",
    // v0.5.1: plus the avatar-tag instructions (expressions the sprite packs offer) in VN mode.
    getNarrationStyle: () => [buildStyleText(getExtras().style), gameAvatarInstructions(), narrationPluginText()].filter(Boolean).join("\n\n"),
  });
}

let busyCount = 0;
function setBusy(delta: number) {
  busyCount = Math.max(0, busyCount + delta);
  useRuntime.setState({ busy: busyCount > 0, ...(busyCount === 0 ? { stepId: null } : {}) });
}

/** Marks the app busy while `fn` runs (used by Chat / Agent mode, so the game and saves wait). */
export async function withBusy<T>(fn: () => Promise<T>): Promise<T> {
  setBusy(1);
  try {
    return await fn();
  } finally {
    setBusy(-1);
  }
}

function wrapProgress(onProgress?: ProgressFn): ProgressFn {
  return (title, message, count, stepId) => {
    if (useRuntime.getState().stepId !== stepId) useRuntime.setState({ stepId });
    onProgress?.(title, message, count, stepId);
  };
}

/** Advances the state machine one step (wizard step or chat turn). */
export async function runNext(action?: string, onProgress?: ProgressFn): Promise<void> {
  const progress = wrapProgress(onProgress);
  const from = getState().view;
  setBusy(1);
  try {
    if (from === "chat" && action) await prepareTurn(action, progress);
    let lastStep = "";
    await next(action, (title, message, count, stepId) => {
      lastStep = stepId;
      progress(title, message, count, stepId);
    });
    logTransition(from, getState().view, lastStep || undefined);
    if (from === "chat") await afterTurn(progress, action ?? "");
    else if (getState().view === "chat") {
      // The story just started: first checkpoint (time travel back to the beginning).
      await updateDirector(progress, "start");
      checkpoint("");
      queueAutoImages();
      void indexCurrentGame();
    }
  } finally {
    useRuntime.setState({ ragText: "", toolNotes: "" });
    setBusy(-1);
  }
}

/** v0.5: before a turn — vector memory retrieval and the game-mode tools step. Never throws. */
async function prepareTurn(action: string, progress: ProgressFn): Promise<void> {
  const s = getSettings();
  let ragText = "";
  let toolNotes = "";
  if (s.rag.enabled) {
    progress("", "", 0, "retrievingMemory");
    ragText = await retrieveForTurn(action);
  }
  if (gameToolsOn(getExtras().toolsEnabled)) {
    progress("", "", 0, "researching");
    try {
      toolNotes = await researchBeforeNarration(action, new AbortController().signal);
      useRuntime.setState({ lastToolError: "" });
    } catch (e) {
      useRuntime.setState({ lastToolError: e instanceof Error ? e.message : String(e) });
    }
  }
  useRuntime.setState({ ragText, toolNotes });
}

/** Records the current point on the current branch (branching / time travel). */
function checkpoint(label: string): void {
  updateExtras((e) => ({
    ...e,
    timeline: recordCheckpoint(e.timeline, getState(), e, label, getSettings().maxCheckpoints, i18n.t("branches.main")),
  }));
}

async function afterTurn(progress: ProgressFn, action: string): Promise<void> {
  cleanLastNarration();
  const settings = getSettings().memory;
  updateExtras((e) => captureSceneSummaries({ ...e, turn: e.turn + 1 }, getState(), settings, lang()));
  const extras = getExtras();
  if (settings.autoConsolidate && extras.turn - extras.lastConsolidationTurn >= Math.max(1, settings.consolidateEvery)) {
    try {
      await consolidate(progress);
    } catch (error) {
      // Never lose the turn because of a failed consolidation; it is retried next turn.
      const message = error instanceof Error ? error.message : String(error);
      useRuntime.setState({ lastConsolidationError: message || "?" });
    }
  }
  if (settings.smartCompress !== false) {
    try {
      await compressMemory(progress, false);
    } catch (error) {
      useRuntime.setState({ lastConsolidationError: error instanceof Error ? error.message : String(error) });
    }
  }
  const due = directorDue(getExtras().director, getState(), getExtras().turn, getSettings().director);
  if (due) await updateDirector(progress, due);
  checkpoint(action);
  queueAutoImages();
  void indexCurrentGame();
}

async function consolidate(progress: ProgressFn): Promise<void> {
  const settings = getSettings().memory;
  const state = getState();
  const prompt = buildConsolidationPrompt(state, getExtras(), settings, lang());
  const onToken = throttle((_t: string, count: number) => progress("", "", count, "consolidatingMemory"), 200, {
    leading: true,
    trailing: true,
  });
  progress("", "", 0, "consolidatingMemory");
  try {
    const result = await getBackend().getObject(prompt, ConsolidationSchema, onToken);
    updateExtras((e) =>
      applyConsolidation(e, result, settings, lang(), {
        eventIndex: getState().events.length,
        protagonistName: getState().protagonist.name,
      }),
    );
    useRuntime.setState({ lastConsolidationError: "" });
  } finally {
    onToken.cancel();
  }
}

// --- v0.6 Director Mode ------------------------------------------------------------------

/** The director's notes, only for the narration prompt (the engine's other prompts don't get them). */
function directorFor(promptText: string): string {
  if (!/Narrate what happens next/.test(promptText)) return "";
  return directorInjection(getExtras().director, getSettings().director);
}

/** A narration must never show the notes: removes anything that leaked (rare, but possible). */
function cleanLastNarration(): void {
  const state = getState();
  const last = state.events[state.events.length - 1];
  if (last?.type !== "narration") return;
  const clean = stripDirectorLeak(last.text);
  if (clean !== last.text) {
    state.set((s) => {
      const e = s.events[s.events.length - 1];
      if (e?.type === "narration") e.text = clean;
    });
  }
}

/** Refreshes the plan. Never throws (a failed plan never costs the turn). */
async function updateDirector(progress: ProgressFn, reason: DirectorReason): Promise<void> {
  const s = getSettings().director;
  if (!s.enabled) return;
  const onToken = throttle((_t: string, count: number) => progress("", "", count, "directing"), 200, { leading: true, trailing: true });
  progress("", "", 0, "directing");
  try {
    const plan = await getBackend().getObject(buildDirectorPrompt(getState(), getExtras(), s.budget, lang()), DirectorSchema, onToken);
    updateExtras((e) => applyDirectorPlan(e, plan, getState(), reason, s));
    useRuntime.setState({ lastDirectorError: "" });
  } catch (error) {
    useRuntime.setState({ lastDirectorError: error instanceof Error ? error.message : String(error) });
  } finally {
    onToken.cancel();
  }
}

/** Debug screen: "Update the plan now". */
export async function updateDirectorNow(onProgress?: ProgressFn): Promise<void> {
  activateBackend();
  setBusy(1);
  try {
    await updateDirector(wrapProgress(onProgress), "manual");
  } finally {
    setBusy(-1);
  }
}

// --- v0.6 smart memory compression -------------------------------------------------------

/** Dedupe always; the model only when a layer is still close to its budget (or `force`). */
async function compressMemory(progress: ProgressFn, force: boolean): Promise<string[]> {
  const settings = getSettings().memory;
  updateExtras((e) => ({ ...e, memory: dedupeMemory(e.memory) }));
  const memory = getExtras().memory;
  const need = force ? { macro: true, recent: true } : compressionNeeded(memory, settings);
  if (!need.macro && !need.recent) return [];
  const onToken = throttle((_t: string, count: number) => progress("", "", count, "compressingMemory"), 200, { leading: true, trailing: true });
  progress("", "", 0, "compressingMemory");
  try {
    const result = await getBackend().getObject(buildCompressionPrompt(memory, need, settings, lang()), CompressionSchema, onToken);
    const applied = applyCompression(getExtras().memory, result, { factsCategory: i18n.t("memory.keyFacts"), turn: getExtras().turn });
    if (applied.changed.length > 0) updateExtras((e) => ({ ...e, memory: applied.memory }));
    return applied.changed;
  } finally {
    onToken.cancel();
  }
}

/** Memory screen: "Compress now". Throws so the UI can show the error. */
export async function compressMemoryNow(onProgress?: ProgressFn): Promise<string[]> {
  activateBackend();
  setBusy(1);
  try {
    return await compressMemory(wrapProgress(onProgress), true);
  } finally {
    setBusy(-1);
  }
}

/** Manual "Consolidate now" button. Throws on failure so the UI can show the error. */
export async function consolidateNow(onProgress?: ProgressFn): Promise<void> {
  activateBackend();
  setBusy(1);
  try {
    await consolidate(wrapProgress(onProgress));
  } finally {
    setBusy(-1);
  }
}

// --- Character Cards ----------------------------------------------------------------

export function addCard(card: CharacterCard): void {
  updateExtras((e) => ({ ...e, cards: [...e.cards, card] }));
}

export function removeCard(id: string): void {
  updateExtras((e) => ({
    ...e,
    cards: e.cards.filter((c) => c.id !== id),
    protagonistCardId: e.protagonistCardId === id ? null : e.protagonistCardId,
  }));
}

function addLore(entries: ReturnType<typeof cardToLoreEntries>) {
  updateExtras((e) => ({ ...e, lorebook: entries.reduce((list, entry) => upsertEntry(list, entry), e.lorebook) }));
}

/** Uses the card as the protagonist the next time the world is generated. */
export function setProtagonistCard(id: string | null): void {
  updateExtras((e) => ({ ...e, protagonistCardId: id }));
  const card = id ? getExtras().cards.find((c) => c.id === id) : undefined;
  if (card) {
    // The protagonist's description goes into the prompt preamble; only its book goes to the lorebook.
    addLore(cardToLoreEntries(card).filter((entry) => entry.title !== card.name));
  }
}

/** Adds the card as an NPC present at the protagonist's current location. */
export function addCardAsNpc(id: string): void {
  const card = getExtras().cards.find((c) => c.id === id);
  if (!card) throw new Error("Card not found");
  const state = getState();
  if (state.view !== "chat") throw new Error("Start a game first");
  const character = cardToCharacter(card, state.protagonist.name);
  if (state.characters.some((c) => normalizeForMatch(c.name) === normalizeForMatch(character.name))) {
    throw new Error(`${character.name} is already in this game`);
  }
  state.set((s) => {
    const locationIndex = s.protagonist.locationIndex;
    s.characters.push({ ...character, locationIndex });
    const index = s.characters.length - 1;
    // Make the NPC part of the current scene's cast (the engine lists the cast from the last location change).
    for (let i = s.events.length - 1; i >= 0; i--) {
      const event = s.events[i];
      if (event.type === "location_change") {
        event.presentCharacterIndices.push(index);
        break;
      }
    }
    s.events.push({ type: "character_introduction", characterIndex: index });
  });
  addLore(cardToLoreEntries(card, state.protagonist.name));
}
