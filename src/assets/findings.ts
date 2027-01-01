/** One thing that is wrong with an app's media, in one line: the file, the rule, and what to do. */
export interface Finding {
  /** The file the finding is about, relative to the app root. */
  file: string;
  rule: string;
  /** What is wrong, then the remedy, in plain words. */
  message: string;
}

/** A file name may hold a line break, which would make one finding look like two. */
// eslint-disable-next-line no-control-regex
export const oneLine = (s: string): string => s.replace(/[\x00-\x1f\x7f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`);

export const formatFinding = (f: Finding): string => oneLine(`${f.file}: ${f.rule}: ${f.message}`);

export const byFile = (a: Finding, b: Finding): number =>
  a.file !== b.file ? (a.file < b.file ? -1 : 1) : a.rule !== b.rule ? (a.rule < b.rule ? -1 : 1) : 0;

/** A manifest that was refused. It lists every problem, each as a finding. */
export class ManifestError extends Error {
  readonly findings: Finding[];
  constructor(findings: Finding[]) {
    super(findings.map(formatFinding).join("\n"));
    this.name = "ManifestError";
    this.findings = findings;
  }
}
