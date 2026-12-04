// SPDX-License-Identifier: AGPL-3.0-or-later
// GGUF model files (and, since Phase 2, GGUF LoRA adapters) stored in the app's private
// documents folder: models/ and loras/ (v0.5: embeddings/ for RAG).

import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";

export interface ModelFile {
  name: string;
  uri: string;
  size: number;
}

export type GgufFolder = "models" | "loras" | "embeddings";

const folderDir = (folder: GgufFolder) => `${FileSystem.documentDirectory}${folder}/`;

async function ensureDir(folder: GgufFolder = "models"): Promise<string> {
  const dir = folderDir(folder);
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  return dir;
}

export async function listModels(folder: GgufFolder = "models"): Promise<ModelFile[]> {
  const dir = await ensureDir(folder);
  const names = await FileSystem.readDirectoryAsync(dir);
  const files: ModelFile[] = [];
  for (const name of names.filter((n) => n.toLowerCase().endsWith(".gguf"))) {
    const info = await FileSystem.getInfoAsync(dir + name);
    files.push({ name, uri: dir + name, size: info.exists && "size" in info ? (info.size ?? 0) : 0 });
  }
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

function fileNameFromUrl(url: string): string {
  const clean = url.split("?")[0].split("#")[0];
  let name = decodeURIComponent(clean.substring(clean.lastIndexOf("/") + 1)) || "model.gguf";
  if (!name.toLowerCase().endsWith(".gguf")) name += ".gguf";
  return name.replace(/[^\w.\-]+/g, "_");
}

export function downloadModel(url: string, onProgress: (fraction: number) => void, folder: GgufFolder = "models") {
  let task: FileSystem.DownloadResumable | null = null;
  const promise = (async () => {
    const dir = await ensureDir(folder);
    const target = dir + fileNameFromUrl(url);
    task = FileSystem.createDownloadResumable(url, `${target}.part`, {}, (p) => {
      if (p.totalBytesExpectedToWrite > 0) onProgress(p.totalBytesWritten / p.totalBytesExpectedToWrite);
    });
    const result = await task.downloadAsync();
    if (!result || result.status >= 400) {
      await FileSystem.deleteAsync(`${target}.part`, { idempotent: true });
      throw new Error(`HTTP ${result?.status ?? "?"}`);
    }
    await FileSystem.moveAsync({ from: `${target}.part`, to: target });
    return target;
  })();
  return {
    promise,
    cancel: async () => {
      await task?.cancelAsync();
    },
  };
}

export async function importModel(folder: GgufFolder = "models"): Promise<string | null> {
  const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: "*/*" });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];
  const dir = await ensureDir(folder);
  let name = (asset.name || "model.gguf").replace(/[^\w.\-]+/g, "_");
  if (!name.toLowerCase().endsWith(".gguf")) name += ".gguf";
  const target = dir + name;
  await FileSystem.moveAsync({ from: asset.uri, to: target });
  return target;
}

export async function deleteModel(uri: string): Promise<void> {
  await FileSystem.deleteAsync(uri, { idempotent: true });
}

export function formatSize(bytes: number): string {
  if (bytes > 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes > 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${bytes} B`;
}
