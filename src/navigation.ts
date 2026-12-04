// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1: lets a screen ask App.tsx to open another ☰ panel (e.g. Chat → Tools).

import { create } from "zustand";

export const useNav = create<{ request: string | null; seq: number }>(() => ({ request: null, seq: 0 }));

export function openPanel(id: string): void {
  useNav.setState((s) => ({ request: id, seq: s.seq + 1 }));
}
