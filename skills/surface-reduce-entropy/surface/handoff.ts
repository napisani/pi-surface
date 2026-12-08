import { ordered, type EntropyState } from "./state.ts";

export function acceptedHandoff(state: EntropyState): string {
  const findings = ordered(state.findings).filter((finding) => finding.status === "accepted");
  return [
    "# Accepted simplifications",
    "",
    state.scope,
    "",
    "These are decisions, not applied changes.",
    ...findings.flatMap((finding) => [
      "",
      `## ${finding.id}: ${finding.title}`,
      "",
      `- Gives up: ${finding.givesUp}`,
      `- Change: ${finding.simplification}`,
      `- Check: ${finding.check ?? "No check recorded. Specify how to verify retained behavior before editing."}`,
      ...(finding.after?.length ? [`- After: ${finding.after.join(", ")}`] : []),
      ...(finding.note ? [`- Decision note: ${finding.note}`] : []),
    ]),
    "",
  ].join("\n");
}
