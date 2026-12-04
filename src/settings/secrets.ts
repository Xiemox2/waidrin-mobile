// SPDX-License-Identifier: AGPL-3.0-or-later
// API keys are stored with expo-secure-store (Android Keystore-backed), never in AsyncStorage.

import * as SecureStore from "expo-secure-store";
import { create } from "zustand";

export type SecretId = "api" | "lan";

const keyName = (id: SecretId) => `waidrin.apiKey.${id}`;

interface SecretsState {
  keys: Record<SecretId, string>;
  loaded: boolean;
}

export const useSecrets = create<SecretsState>(() => ({ keys: { api: "", lan: "" }, loaded: false }));

export async function loadSecrets(): Promise<void> {
  const [api, lan] = await Promise.all([
    SecureStore.getItemAsync(keyName("api")).catch(() => null),
    SecureStore.getItemAsync(keyName("lan")).catch(() => null),
  ]);
  useSecrets.setState({ keys: { api: api ?? "", lan: lan ?? "" }, loaded: true });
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
