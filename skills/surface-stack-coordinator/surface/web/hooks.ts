import { createSurfaceHooks } from "../../../../web/kit/store.ts";
import type { Action } from "../actions.ts";
import type { StackState } from "../state.ts";
export const { usePost, useSelect } = createSurfaceHooks<StackState, Action>();
