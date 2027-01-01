/** `design-kit assets sync`: fill each declared file's `sha256` and `bytes`. It changes nothing else and adds no entry. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Finding } from "./findings.js";
import { FILE_KEYS, manifestPath, parseAssets, readRawAssets, type ManifestLocation } from "./manifest.js";
import { isNoApps, type AssetsDocument } from "./types.js";

type Json = Record<string, unknown>;

/** A file entry with its keys in the order the README lists them; a `$` key keeps its place at the front. */
export function orderedEntry(entry: Json): Json {
  const out: Json = {};
  for (const k of Object.keys(entry)) if (k.startsWith("$")) out[k] = entry[k];
  for (const k of FILE_KEYS) if (entry[k] !== undefined) out[k] = entry[k];
  return out;
}

export const hashOf = (bytes: Buffer): { sha256: string; bytes: number } => ({ sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length });

export const manifestText = (doc: unknown): string => JSON.stringify(doc, null, 2) + "\n";

export interface SyncResult {
  /** The files whose hash or size was written. */
  updated: string[];
  /** The declared files that could not be read. */
  findings: Finding[];
  declared: number;
  doc: AssetsDocument | null;
}

export function syncAssets(at: ManifestLocation): SyncResult {
  const raw = readRawAssets(at);
  const file = manifestPath(at);
  if (raw === undefined) return { updated: [], declared: 0, doc: null, findings: [{ file, rule: "missing-manifest", message: "this app has no media manifest. Run `design-kit assets init` to write one." }] };
  const doc = parseAssets(raw, { file, needHashes: false });
  if (isNoApps(doc)) return { updated: [], declared: 0, doc, findings: [] };

  const updated: string[] = [];
  const findings: Finding[] = [];
  const fill = (entry: Json): Json => {
    const p = (entry["path"] as string).trim();
    let bytes: Buffer;
    try {
      bytes = fs.readFileSync(path.join(at.rootDir, p));
    } catch {
      findings.push({ file: p, rule: "missing-file", message: `${file} declares it, and it does not exist. Restore the file, correct the path, or remove the entry.` });
      return entry;
    }
    const now = hashOf(bytes);
    if (entry["sha256"] === now.sha256 && entry["bytes"] === now.bytes) return entry;
    updated.push(p);
    return orderedEntry({ ...entry, ...now });
  };
  const next: Json = { ...(raw as Json) };
  for (const key of ["files", "framework_placed"]) if (Array.isArray(next[key])) next[key] = (next[key] as Json[]).map(fill);
  if (updated.length > 0) fs.writeFileSync(path.join(at.rootDir, at.designDir, "assets.json"), manifestText(next));
  return { updated, findings, declared: doc.files.length + doc.framework_placed.length, doc };
}
