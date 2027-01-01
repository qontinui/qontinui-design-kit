/** One thing that is wrong with an app's media, in one line: the file, the rule, and what to do. */
export interface Finding {
  /** The file the finding is about, relative to the app root. */
  file: string;
  rule: string;
  /** What is wrong, then the remedy, in plain words. */
  message: string;
}

export const formatFinding = (f: Finding): string => `${f.file}: ${f.rule}: ${f.message}`;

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
