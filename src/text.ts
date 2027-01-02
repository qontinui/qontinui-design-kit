/**
 * Is the file what the kit writes? Git may store a text file with LF and check
 * it out with CRLF (`core.autocrlf`), so a line ending alone is no difference.
 */
export const sameText = (file: string, written: string): boolean => lf(file) === lf(written);

/** Both sides, because a value of the source may hold a CRLF of its own. */
const lf = (text: string): string => text.replaceAll("\r\n", "\n");
