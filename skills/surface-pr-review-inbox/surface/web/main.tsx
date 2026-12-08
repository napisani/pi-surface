import { mountWorkflow } from "../../../../web/kit/mountWorkflow.ts";
import type { InboxState } from "../state.ts";
import { InboxPage } from "./InboxPage.tsx";

mountWorkflow<InboxState>({
  Page: InboxPage,
  brand: "PR review inbox",
  empty: "Run /skill:surface-pr-review-inbox in Pi.",
  loaded: (state) => Boolean(state.login),
});
