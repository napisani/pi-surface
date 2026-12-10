import { mountWorkflow } from "../../../../web/kit/mountWorkflow.ts";
import type { StackState } from "../state.ts";
import { StackPage } from "./StackPage.tsx";
mountWorkflow<StackState>({
  Page: StackPage,
  brand: "Stack coordinator",
  empty: "Open a PR with /skill:surface-stack-coordinator.",
  loaded: (state) => Boolean(state.repo),
});
