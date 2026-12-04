// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.7.0 engine verification: Ed25519 manifest signature + sha256 of every file (pure JS, Hermes-safe).
import { sha256 } from "@noble/hashes/sha256";
import nacl from "tweetnacl";
import { ENGINE_PUBLIC_KEY } from "./publicKey";
import { fromBase64, hex, utf8 } from "./state";

/** True if `signatureB64` is a valid signature of the exact manifest text. */
export function verifyManifestSignature(manifestText: string, signatureB64: string, publicKeyB64 = ENGINE_PUBLIC_KEY): boolean {
  try {
    const sig = fromBase64(signatureB64.trim());
    const key = fromBase64(publicKeyB64);
    if (sig.length !== 64 || key.length !== 32) return false;
    return nacl.sign.detached.verify(utf8(manifestText), sig, key);
  } catch {
    return false;
  }
}

/** Streaming sha256: feed base64 chunks (as read from disk), get the hex digest. */
export function createSha256() {
  const h = sha256.create();
  return {
    updateBase64(chunk: string) {
      h.update(fromBase64(chunk));
    },
    update(bytes: Uint8Array) {
      h.update(bytes);
    },
    hex: () => hex(h.digest()),
  };
}
