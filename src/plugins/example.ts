// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6: example plugin (also in docs/plugins/example-recap.json).

export const EXAMPLE_PLUGIN = {
  format: "waidrin-plugin",
  formatVersion: 1,
  id: "recap-and-mood",
  name: "Recap & mood",
  version: "1.0.0",
  author: "Waidrin Mobile",
  description: "Adds a /recap command, a /mood command, a gentle foreshadowing hint for the narrator and a help panel.",
  hooks: {
    narration: "Now and then, end a paragraph with a subtle hint of something that will matter later.",
    chat: "When the user writes /recap, they want a short recap of the conversation so far.",
  },
  commands: [
    { name: "recap", description: "Ask for a short recap of the story so far", template: "I pause and think back over everything that has happened so far in {{world}}. {{args}}", target: "game" },
    { name: "mood", description: "Describe the atmosphere around you", template: "I take a moment to take in the mood and atmosphere of {{location}}. {{args}}", target: "both" },
  ],
  panels: [
    {
      id: "help",
      title: "How to use",
      content: "Type /recap or /mood in the action box (game) or /mood in a chat.\n\nWorld: {{world}} · Protagonist: {{protagonist}} · Turn {{turn}}",
    },
  ],
};
