// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit tests for v0.5.1: avatar tags streamed by the model, and the tools warning gate.
// Run with: npm run test:unit

import assert from "node:assert/strict";
import test from "node:test";
import { initialState, type State } from "@waidrin/engine";
import { stripAvatarTags as stripFromVectors } from "../src/avatar/tags";
import { liveExpression } from "../src/avatar/expression";
import { BLINK_EXPRESSIONS, GESTURE_KEYFRAMES, gestureDuration } from "../src/avatar/motion";
import { AvatarStreamParser, GESTURES, avatarInstructions, expressionAt, gesturesIn, parseAvatarTags, stripAvatarTags } from "../src/avatar/tags";
import { exportGameZip, importGameZip } from "../src/game/archive";
import { keywordSearchEvents } from "../src/chat/builtinTools";
import { groupHistoryFor } from "../src/chat/group";
import { buildSystemPrompt } from "../src/chat/prompt";
import { changeToolsSwitch, defaultToolsOn, gameToolsOn, normalizeToolsDefault } from "../src/chat/toolsGate";
import { defaultExtras, eventsToText } from "../src/game/memory";
import { snapshotEngine } from "../src/game/saves";
import { buildVnPages } from "../src/vn/emotion";

// --- Tag parsing -----------------------------------------------------------------------------

test("tags: parsed, hidden and located in the clean text", () => {
  const p = parseAvatarTags("[expr:happy]Hello there. [anim:nod]Nice to meet you.");
  assert.equal(p.text, "Hello there. Nice to meet you.");
  assert.deepEqual(p.directives, [
    { kind: "expr", value: "happy", target: undefined, at: 0 },
    { kind: "anim", value: "nod", target: undefined, at: 13 },
  ]);
  assert.equal(p.pending, false);
});

test("tags: case-insensitive key, ':' or '=' separator, named characters, unknown names still hidden", () => {
  const p = parseAvatarTags("A [EXPR=Joy] b [Anim: Borin = Jump] c [expr:Ayla=sad]d [anim:flyaway]e");
  assert.equal(p.text, "A b c d e");
  assert.deepEqual(
    p.directives.map((d) => [d.kind, d.value, d.target]),
    [["expr", "joy", undefined], ["anim", "jump", "Borin"], ["expr", "sad", "Ayla"], ["anim", "flyaway", undefined]],
  );
  // Unknown gestures are ignored by the helpers; targeting works by full or first name.
  assert.deepEqual(gesturesIn(p.directives, "Borin the Dwarf", Number.POSITIVE_INFINITY), ["jump"]);
  assert.deepEqual(gesturesIn(p.directives, "Ayla", Number.POSITIVE_INFINITY), []);
  assert.equal(expressionAt(p.directives, "Ayla", Number.POSITIVE_INFINITY), "sad");
  assert.equal(expressionAt(p.directives, "Borin", Number.POSITIVE_INFINITY), "joy", "untargeted = whoever speaks");
});

test("tags: ordinary brackets are not touched", () => {
  const t = "He read [the sign] and [x] then [expression of doubt] and [anim] ok.";
  assert.equal(stripAvatarTags(t), t);
  assert.equal(parseAvatarTags(t).directives.length, 0);
  assert.equal(stripAvatarTags("no brackets"), "no brackets");
});

// --- Tags split across streamed chunks ---------------------------------------------------------

const STORY = "[expr:Borin=angry]**Borin** slams the table. [anim:Borin=shake]\"No!\" [expr:Ayla=fear]Ayla steps back.[anim:tremble]";

test("streaming: a tag cut at ANY position gives the same result as the whole text", () => {
  const whole = parseAvatarTags(STORY);
  assert.equal(whole.text.includes("["), false);
  for (let i = 0; i <= STORY.length; i++) {
    const s = new AvatarStreamParser();
    const a = s.push(STORY.slice(0, i));
    const b = s.push(STORY.slice(i));
    assert.equal(a.text + b.text, whole.text, `split at ${i}`);
    assert.deepEqual([...a.directives, ...b.directives], whole.directives, `split at ${i}`);
    // Never shows half a tag.
    assert.equal(/\[(e|a)/i.test(a.text), false, `partial tag visible at ${i}: ${a.text}`);
  }
});

test("streaming: character by character, in 3-char chunks, and re-parsing the accumulated text", () => {
  const whole = parseAvatarTags(STORY);
  for (const size of [1, 3, 7]) {
    const s = new AvatarStreamParser();
    let text = "";
    const dirs = [];
    for (let i = 0; i < STORY.length; i += size) {
      const r = s.push(STORY.slice(i, i + size));
      text += r.text;
      dirs.push(...r.directives);
    }
    assert.equal(text, whole.text, `size ${size}`);
    assert.deepEqual(dirs, whole.directives, `size ${size}`);
  }
  // What the UI does: re-parse the accumulated text on each update.
  let acc = "";
  let lastVisible = "";
  for (const ch of STORY) {
    acc += ch;
    const p = parseAvatarTags(acc);
    assert.equal(p.text.includes("["), false, `at "${acc.slice(-12)}"`);
    assert.ok(p.text.startsWith(lastVisible.slice(0, -1)) || lastVisible === "", "visible text only grows");
    lastVisible = p.text;
  }
});

test("streaming: tags are held back while incomplete and released/ignored correctly", () => {
  assert.deepEqual(parseAvatarTags("Hi [ex"), { text: "Hi ", directives: [], pending: true });
  assert.equal(parseAvatarTags("Hi [expr:ha").text, "Hi ");
  assert.equal(parseAvatarTags("Hi [expr:happy").pending, true);
  const done = parseAvatarTags("Hi [expr:happy]");
  assert.equal(done.pending, false);
  assert.equal(done.directives[0].value, "happy");
  // Something that cannot become a tag is shown immediately.
  assert.equal(parseAvatarTags("a [zebra").text, "a [zebra");
  // A lone "[" at the very end of the stream is released by finish().
  const s = new AvatarStreamParser();
  s.push("The end [");
  assert.equal(s.finish().text, "The end [");
  // A broken tag never swallows the story: it stops being a candidate when too long / newline.
  assert.equal(parseAvatarTags("a [expr:happy\nnext line").text, "a [expr:happy\nnext line");
});

// --- Fallback and expression choice ------------------------------------------------------------

test("expression: the model's tag wins, the keyword classifier is the fallback", () => {
  const withTag = liveExpression("[expr:sadness]She smiles and laughs.", "Ayla", true);
  assert.equal(withTag.expression, "sadness");
  assert.equal(withTag.fromModel, true);
  const none = liveExpression("She smiles and laughs happily.", "Ayla", true);
  assert.equal(none.fromModel, false);
  assert.equal(none.expression, "joy");
  const off = liveExpression("[expr:sadness][anim:nod]She smiles and laughs.", "Ayla", false);
  assert.equal(off.fromModel, false, "control off: tags ignored");
  assert.equal(off.expression, "joy");
  assert.deepEqual(off.gestures, []);
  assert.equal(off.text, "She smiles and laughs.", "…but still hidden");
  assert.deepEqual(liveExpression("[anim:nod] x [anim:jump] y", null, true).gestures, ["nod", "jump"]);
  // The last tag for the character wins; another character's tag does not count.
  assert.equal(liveExpression("[expr:joy]a[expr:Borin=anger]b[expr:fear]c", "Ayla", true).expression, "fear");
  assert.equal(liveExpression("[expr:joy]a[expr:Borin=anger]b", "Borin", true).expression, "anger");
});

// --- Visual novel pages --------------------------------------------------------------------------

test("vn: tags are attached to pages, hidden, and an expression stays until changed", () => {
  const text =
    '[expr:Borin=angry]**Borin** slams the table. [anim:Borin=shake]"No deal!"\n\n[expr:Ayla=fear]**Ayla** steps back. [anim:tremble]\n\n"Please," she says.\n\n**Borin** sighs. [expr:neutral]Done.';
  const pages = buildVnPages(text, ["Borin", "Ayla"], 320);
  assert.equal(pages.map((p) => p.text).join(" ").includes("["), false);
  assert.equal(pages.length, 4);
  assert.equal(pages[0].speaker, "Borin");
  assert.equal(pages[0].expression, "angry");
  assert.deepEqual(pages[0].gestures, ["shake"]);
  assert.equal(pages[1].speaker, "Ayla");
  assert.equal(pages[1].expression, "fear");
  assert.deepEqual(pages[1].gestures, ["tremble"]);
  assert.equal(pages[2].speaker, "Ayla");
  assert.equal(pages[2].expression, "fear", "stays for Ayla");
  assert.deepEqual(pages[2].gestures, []);
  assert.equal(pages[3].speaker, "Borin");
  assert.equal(pages[3].expression, "neutral");
  assert.equal(pages[3].gestures.length, 0);
});

test("vn: no tags → classifier emotion only; while streaming a half tag is not shown", () => {
  const pages = buildVnPages("**Ayla** smiles and laughs. She is happy.", ["Ayla"]);
  assert.equal(pages[0].expression, null);
  assert.equal(pages[0].emotion, "joy");
  const partial = buildVnPages("**Ayla** smiles. [expr:ha", ["Ayla"]);
  assert.equal(partial[0].text, "Ayla smiles.");
  const complete = buildVnPages("**Ayla** smiles. [expr:happy]", ["Ayla"]);
  assert.equal(complete[0].expression, "happy");
  // The same narration, longer: page starts are stable, so a gesture is attached to the same page.
  const a = buildVnPages("**Ayla** nods. [anim:nod]", ["Ayla"]);
  const b = buildVnPages("**Ayla** nods. [anim:nod] And then she waits.", ["Ayla"]);
  assert.equal(a[0].start, b[0].start);
  assert.deepEqual(a[0].gestures, ["nod"]);
});

// --- Tags never leak into other features -----------------------------------------------------------

test("tags are removed from memory text, searches and group histories; kept in the stored text", () => {
  const raw = "[expr:joy]**Borin** pours ale. [anim:nod]The map shows the north.";
  const state = { ...initialState, protagonist: { ...initialState.protagonist, name: "Hero" }, events: [{ type: "narration", text: raw, id: "e", locationIndex: 0 }] } as unknown as State;
  assert.equal(eventsToText(state, 0, 1000).includes("["), false);
  assert.equal(keywordSearchEvents(state.events, "map north").includes("[expr"), false);
  assert.equal(stripFromVectors(raw), "Borin pours ale. The map shows the north.".replace("Borin", "**Borin**"));
  const hist = groupHistoryFor("b", [{ id: "1", role: "assistant", content: "[expr:joy]Hi!", at: 0, speakerId: "a", speakerName: "Ayla" }], "Me");
  assert.equal(hist[0].content, "Ayla: Hi!");
  assert.equal(state.events[0].type === "narration" && state.events[0].text, raw);
});

// --- Instructions for the model ----------------------------------------------------------------------

test("instructions: list the sprite expressions, the gestures and the tag format", () => {
  const multi = avatarInstructions({ expressions: { Ayla: ["neutral", "joy", "fear"], Borin: ["angry"] }, multi: true });
  assert.match(multi, /\[expr:Name=happy\]/);
  assert.match(multi, /Ayla: neutral, joy, fear/);
  assert.match(multi, /Borin: angry/);
  for (const g of GESTURES) assert.ok(multi.includes(g));
  const single = avatarInstructions({ expressions: { Ayla: ["joy"] }, multi: false });
  assert.match(single, /\[expr:happy\]/);
  assert.doesNotMatch(single, /Name=/);
  const none = avatarInstructions({ expressions: {}, multi: false });
  assert.doesNotMatch(none, /Expression:/);
  assert.match(none, /\[anim:nod\]/);
  // Chat prompts append it before the user's extra text.
  const prompt = buildSystemPrompt({ card: null, userName: "Me", extra: "EXTRA", agent: false, avatar: single });
  assert.ok(prompt.indexOf("animated character portrait") < prompt.indexOf("EXTRA"));
  assert.doesNotMatch(buildSystemPrompt({ card: null, userName: "Me", extra: "", agent: false }), /portrait/);
});

test("motion: every gesture ends at rest and takes a sensible time", () => {
  for (const g of GESTURES) {
    const frames = GESTURE_KEYFRAMES[g];
    const end = frames[frames.length - 1];
    assert.deepEqual([end.dx, end.dy, end.rot, end.scale], [0, 0, 0, 1], g);
    assert.ok(gestureDuration(g) >= 300 && gestureDuration(g) <= 1500, g);
  }
  assert.ok(BLINK_EXPRESSIONS.includes("blink"));
});

// --- Tools gate ------------------------------------------------------------------------------------------

test("tools gate: the default only counts when it was confirmed; games default to off", () => {
  assert.equal(defaultToolsOn({ enabled: false, confirmedAt: 5 }), false);
  assert.equal(defaultToolsOn({ enabled: true }), false, "v0.5.0 setting without the warning");
  assert.equal(defaultToolsOn({ enabled: true, confirmedAt: 0 }), false);
  assert.equal(defaultToolsOn({ enabled: true, confirmedAt: 1700 }), true);
  assert.deepEqual(normalizeToolsDefault({ enabled: true, other: 1 }), { enabled: false, other: 1 });
  const ok = { enabled: true, confirmedAt: 9 };
  assert.equal(normalizeToolsDefault(ok), ok);
  assert.equal(gameToolsOn(undefined), false);
  assert.equal(gameToolsOn(false), false);
  assert.equal(gameToolsOn(true), true);
  assert.equal(defaultExtras("en").toolsEnabled ?? false, false);
});

test("tools gate: turning ON asks first; declining changes nothing; OFF is immediate", async () => {
  const calls: string[] = [];
  const applied: [boolean, number][] = [];
  const apply = (on: boolean, at: number) => void applied.push([on, at]);
  const yes = async () => (calls.push("ask"), true);
  const no = async () => (calls.push("ask"), false);

  assert.equal(await changeToolsSwitch(true, no, apply, 123), false);
  assert.deepEqual(applied, []);
  assert.equal(await changeToolsSwitch(true, yes, apply, 123), true);
  assert.deepEqual(applied, [[true, 123]]);
  assert.equal(await changeToolsSwitch(false, no, apply, 456), true);
  assert.deepEqual(applied, [[true, 123], [false, 0]]);
  assert.deepEqual(calls, ["ask", "ask"], "OFF never asks");
});

test("tools gate: imported / synced games always start with tools off", () => {
  const engine = snapshotEngine({ ...initialState, view: "chat" } as State);
  const meta = { id: "g", name: "G", createdAt: 1, updatedAt: 1 };
  const extras = { ...defaultExtras("en"), toolsEnabled: true };
  const zip = exportGameZip({ meta, data: { version: 1, engine, extras }, images: [], appVersion: "t" });
  const back = importGameZip(zip);
  assert.equal(gameToolsOn(back.data.extras.toolsEnabled), false);
});
