/**
 * The manifests of another owner. qontinui-studio writes `studio-manifest.json`
 * beside the pictures it publishes into an app (its `publish.py`
 * `_manifest_entry`, plus the fields `studio compile` adds), and stays the
 * authority for that directory: design-kit reads it and copies nothing into
 * `assets.json`.
 *
 *     { "generated_by": "qontinui-studio",
 *       "slots": { "<slot>": {
 *          "files":  { "<format>": "<file name>" },
 *          "sha256": { "<format>": "<hex digest>" },
 *          "ai_generated": true, "binding": { "alt_text"?: "..." }, "alt_text"?: "...",
 *          "licence"?: { "commercial_use": "yes", "source": "...", "tos_reviewed": "..." }, ... } } }
 *
 * A slot that names a lucide icon has empty `files`, and ships no file.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { CompiledMedia } from "./compiled-types.js";
import type { Finding } from "./findings.js";
import { isPlainFile, leadsTo } from "./links.js";
import { contentTypeOf } from "./manifest.js";
import { bytesMatch, rowOf } from "./recognise.js";
import type { ManagedDirectory } from "./types.js";

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

const RULE = "managed-disagrees";

export interface ManagedRead {
  media: CompiledMedia[];
  findings: Finding[];
  /**
   * By path: the facts the studio format has a field for and this entry leaves
   * open. Studio writes both for every picture it publishes, and its own gate
   * refuses a licence nobody reviewed, so a new picture can be asked for them.
   */
  notRecorded: Map<string, string[]>;
}

/** `marketing.home.hero` in words: `Marketing home hero`. */
function slotTitle(slot: string): string {
  const words = slot.split(/[._-]+/).filter((w) => w !== "").join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Studio's record of the generator's terms, as the manifest's two licence
 * fields. Terms nobody reviewed are unknown, as in studio itself. Terms that
 * forbid commercial use are known, and the closed list of licences has no word
 * for them: the licence stays `unknown`, and the note says what they are.
 */
function licenceOf(raw: unknown): Pick<CompiledMedia, "licence" | "licence_note"> & { recorded: boolean } {
  const use = isObject(raw) ? raw["commercial_use"] : undefined;
  const reviewed = isObject(raw) ? text(raw["tos_reviewed"]) : null;
  if (!isObject(raw) || reviewed === null || (use !== "yes" && use !== "no")) return { licence: "unknown", licence_note: null, recorded: false };
  const source = text(raw["source"]);
  return {
    licence: use === "yes" ? "commercial" : "unknown",
    licence_note: `The image generator's terms ${use === "yes" ? "allow" : "do not allow"} commercial use, read on ${reviewed}${source ? ` (${source})` : ""}.`,
    recorded: true,
  };
}

/** The media a managed directory holds, by its own manifest, and every place where the two disagree. */
export function readManaged(rootDir: string, m: ManagedDirectory): ManagedRead {
  const findings: Finding[] = [];
  const refuse = (file: string, message: string): void => void findings.push({ file, rule: RULE, message });
  const notRecorded = new Map<string, string[]>();
  const done = (media: CompiledMedia[]): ManagedRead => ({ media, findings, notRecorded });
  const fix = "Publish again from qontinui-studio, which writes both";

  // Before it is read: a message about what a link leads to would print it.
  if (leadsTo(path.join(rootDir, m.manifest)) === "file" && !isPlainFile(rootDir, m.manifest)) {
    refuse(m.manifest, `is a link, or lies behind one, so it may not be in the repo. Replace the link with the manifest itself.`);
    return done([]);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(rootDir, m.manifest), "utf8"));
  } catch (e) {
    refuse(m.manifest, `cannot be read, and design/assets.json says it owns ${m.directory}/: ${(e as Error).message}. Restore it, or correct managed_elsewhere.`);
    return done([]);
  }
  if (!isObject(raw) || raw["generated_by"] !== "qontinui-studio" || !isObject(raw["slots"])) {
    refuse(m.manifest, `is not a qontinui-studio manifest (an object with "generated_by": "qontinui-studio" and "slots"). ${fix}, or correct managed_elsewhere.`);
    return done([]);
  }
  const media: CompiledMedia[] = [];
  const named = new Set<string>();
  for (const [slot, entry] of Object.entries(raw["slots"])) {
    if (!isObject(entry) || !isObject(entry["files"]) || !isObject(entry["sha256"])) {
      refuse(m.manifest, `the slot ${slot} has no files and sha256. ${fix}.`);
      continue;
    }
    const binding = isObject(entry["binding"]) ? entry["binding"] : {};
    const { recorded, ...licence } = licenceOf(entry["licence"]);
    const ai = typeof entry["ai_generated"] === "boolean" ? entry["ai_generated"] : null;
    for (const [format, name] of Object.entries(entry["files"])) {
      const row = typeof name === "string" ? rowOf(name) : null;
      // Studio writes files directly into the directory; a name with a path part is not one of them.
      if (typeof name !== "string" || /[\\/]/.test(name) || row === null || row.only_inside !== null) {
        refuse(m.manifest, `the slot ${slot} names ${JSON.stringify(name)} for ${format}, which is not the plain name of a media file. ${fix}.`);
        continue;
      }
      const p = `${m.directory}/${name}`;
      if (named.has(p)) {
        refuse(p, `${m.manifest} names this file twice. ${fix}.`);
        continue;
      }
      named.add(p);
      const sha = entry["sha256"][format];
      if (typeof sha !== "string" || !/^[0-9a-f]{64}$/.test(sha)) {
        refuse(p, `${m.manifest} has no sha256 for it. ${fix}.`);
        continue;
      }
      let bytes: Buffer;
      try {
        bytes = fs.readFileSync(path.join(rootDir, p));
      } catch {
        refuse(p, `${m.manifest} names this file, and it does not exist. ${fix}.`);
        continue;
      }
      if (!isPlainFile(rootDir, p)) {
        refuse(p, `${m.manifest} names it, and it is a link, or lies behind one. Replace the link with the file itself.`);
        continue;
      }
      if (createHash("sha256").update(bytes).digest("hex") !== sha) {
        refuse(p, `its content differs from the sha256 in ${m.manifest}. ${fix}.`);
        continue;
      }
      if (!bytesMatch(p, bytes)) {
        refuse(p, `its content is not what its name says. ${fix}.`);
        continue;
      }
      const open = [...(recorded ? [] : ["licence"]), ...(ai === null ? ["ai_generated"] : [])];
      if (open.length > 0) notRecorded.set(p, open);
      media.push({
        path: p,
        placement: "managed_elsewhere",
        category: row.categories.includes("images") ? "images" : (row.categories[0] as CompiledMedia["category"]),
        type: row.type,
        content_type: contentTypeOf(p),
        sha256: sha,
        bytes: bytes.length,
        title: slotTitle(slot),
        used_for: `Fills the picture place "${slot}".`,
        alt: text(binding["alt_text"]) ?? text(entry["alt_text"]),
        decorative: false,
        // Studio has no field for an origin; the one fact it records is whether a model made the picture.
        origin: ai === true ? "generated" : "unknown",
        ...licence,
        licence_file: null,
        ai_generated: ai,
        role: null,
        source: null,
        family: null,
        required_by: null,
        managed_by: m.manifest,
      });
    }
  }
  return done(media);
}
