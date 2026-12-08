import { createSurfaceHooks } from "../../../../web/kit/store.ts";
import type { KeybindingsAction } from "../actions.ts";
import type { KeybindingsState } from "../state.ts";

export const { useSelect: useKeybindings, usePost } = createSurfaceHooks<KeybindingsState, KeybindingsAction>();
