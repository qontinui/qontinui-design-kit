/**
 * What a media file is, by its bytes. The name says what it should be; coord
 * and the web backend read the bytes too, and serve nothing that disagrees.
 */
import { MEDIA_TYPE_TABLE, type MediaTypeRow } from "./media-types.js";

export const extensionOf = (path: string): string => {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot + 1).toLowerCase();
};

/** The row of the media table an extension belongs to, or null for a file that is not media. */
export const rowOf = (path: string): MediaTypeRow | null => MEDIA_TYPE_TABLE.find((r) => Object.hasOwn(r.extensions, extensionOf(path))) ?? null;

const ascii = (b: Buffer, from: number, to: number): string => b.toString("latin1", from, to);

/** The brand of an ISO media file (`ftyp` box), or null. */
const ftyp = (b: Buffer): string | null => (b.length >= 12 && ascii(b, 4, 8) === "ftyp" ? ascii(b, 8, 12) : null);
const AVIF_BRANDS = ["avif", "avis"];
/** ISO media brands that are a picture or QuickTime, not MP4. */
const NOT_MP4 = [...AVIF_BRANDS, "mif1", "msf1", "heic", "heix", "hevc", "hevx", "qt  "];

/** Every brand an `ftyp` box lists: an AVIF file may name `mif1` first and `avif` among the compatible ones. */
function brands(b: Buffer): string[] {
  const end = Math.min(b.readUInt32BE(0), b.length);
  const out = [ascii(b, 8, 12)];
  for (let i = 16; i + 4 <= end; i += 4) out.push(ascii(b, i, i + 4));
  return out;
}

/** Is the root element `svg`? Reads past a BOM, an XML declaration, comments and a doctype. */
function isSvg(b: Buffer): boolean {
  let s = b.toString("utf8").replace(/^\uFEFF/, "");
  for (;;) {
    s = s.trimStart();
    const skipped = /^(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\]\s*)?>)/i.exec(s);
    if (!skipped) break;
    s = s.slice(skipped[0].length);
  }
  return /^<(?:[A-Za-z_][\w.-]*:)?svg(?=[\s/>])/.test(s);
}

/** A Lottie animation: a JSON object with `v` and `layers`. */
export function isLottie(b: Buffer): boolean {
  try {
    const v: unknown = JSON.parse(b.toString("utf8"));
    return typeof v === "object" && v !== null && !Array.isArray(v) && "v" in v && Array.isArray((v as { layers?: unknown }).layers);
  } catch {
    return false;
  }
}

const SFNT = "\x00\x01\x00\x00";

/** Do the bytes hold what the extension says? False for an extension that is not media. */
export function bytesMatch(path: string, b: Buffer): boolean {
  const head = (s: string): boolean => ascii(b, 0, s.length) === s;
  switch (extensionOf(path)) {
    case "png":
      return head("\x89PNG\r\n\x1a\n");
    case "jpg":
    case "jpeg":
      return head("\xff\xd8\xff");
    case "gif":
      return head("GIF87a") || head("GIF89a");
    case "webp":
      return head("RIFF") && ascii(b, 8, 12) === "WEBP";
    case "avif":
      return ftyp(b) !== null && brands(b).some((x) => AVIF_BRANDS.includes(x));
    case "svg":
      return isSvg(b);
    case "ico":
      return head("\x00\x00\x01\x00");
    case "icns":
      return head("icns");
    case "mp4": {
      const brand = ftyp(b);
      return brand !== null && !NOT_MP4.includes(brand);
    }
    case "webm":
      // EBML, whose header names the document type: Matroska has the same signature.
      return head("\x1a\x45\xdf\xa3") && ascii(b, 0, 64).includes("webm");
    case "json":
      return isLottie(b);
    case "woff2":
      return head("wOF2");
    case "woff":
      return head("wOFF");
    case "ttf":
      return head(SFNT) || head("true");
    case "otf":
      // An .otf may hold TrueType outlines, which carry the TrueType signature.
      return head("OTTO") || head(SFNT);
    default:
      return false;
  }
}

/** A Git LFS pointer: the text that stands in the repo for a file whose bytes are elsewhere. */
export const isLfsPointer = (b: Buffer): boolean => ascii(b, 0, 43) === "version https://git-lfs.github.com/spec/v1\n";
