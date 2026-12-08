import { mountWorkflow } from "../../../../web/kit/mountWorkflow.ts";
import type { ReviewState } from "../../../../src/kit/review/state.ts";
import { ReviewPage } from "../../../../web/kit/review/ReviewPage.tsx";

mountWorkflow<ReviewState>({
  Page: ReviewPage,
  brand: "code review",
  empty: "Ask the agent to review your changes or a PR on the web page.",
  loaded: (s) => Boolean(s.target),
  revisionKey: (s) => (s.target ? `${s.target.worktree}@${s.target.revision}` : ""),
});
