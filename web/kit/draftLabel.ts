import type { DraftStatus } from "../../src/kit/github-draft.ts";

export const DRAFT_LABEL = { draft: "draft", posting: "posting…", posted: "posted", failed: "failed" } satisfies Record<DraftStatus, string>;
