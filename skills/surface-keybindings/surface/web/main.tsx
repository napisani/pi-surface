import { mountWorkflow } from "../../../../web/kit/mountWorkflow.ts";
import type { KeybindingsState } from "../state.ts";
import { KeybindingsPage } from "./KeybindingsPage.tsx";

mountWorkflow<KeybindingsState>({
  Page: KeybindingsPage,
  brand: "keybindings",
  empty: "The keyboard shows up here once the agent loads the catalog.",
  loaded: (state) => state.catalog !== null,
});
