// SPDX-License-Identifier: AGPL-3.0-or-later
// API keys are stored with expo-secure-store (Android Keystore-backed), never in AsyncStorage.

import * as SecureStore from "expo-secure-store";
import { create } from "zustand";

export type SecretId = "api" | "lan" | "nightmare";
const IDS: SecretId[] = ["api", "lan", "nightmare"];

const keyName = (id: SecretId) => `waidrin.apiKey.${id}`;

interface SecretsState {
  keys: Record<SecretId, string>;
  loaded: boolean;
}

export const useSecrets = create<SecretsState>(() => ({ keys: { api: "", lan: "", nightmare: "" }, loaded: false }));

export async function loadSecrets(): Promise<void> {
  // v0.4.1: "nightmare" is the token of Nightmare Mobile's local API.
  const values = await Promise.all(IDS.map((id) => SecureStore.getItemAsync(keyName(id)).catch(() => null)));
  const keys = Object.fromEntries(IDS.map((id, i) => [id, values[i] ?? ""])) as Record<SecretId, string>;
  useSecrets.setState({ keys, loaded: true });
}

export async function saveSecret(id: SecretId, value: string): Promise<void> {
  const trimmed = value.trim();
  if (trimmed) {
    await SecureStore.setItemAsync(keyName(id), trimmed);
  } else {
    await SecureStore.deleteItemAsync(keyName(id));
  }
  useSecrets.setState((s) => ({ keys: { ...s.keys, [id]: trimmed } }));
}

export function getSecret(id: SecretId): string {
  return useSecrets.getState().keys[id];
}
