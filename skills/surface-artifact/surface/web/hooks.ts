import { createSurfaceHooks } from "../../../../web/kit/store.ts";
import type { ArtifactAction } from "../actions.ts";
import type { ArtifactState } from "../state.ts";

export const { useSelect: useArtifacts, usePost } = createSurfaceHooks<ArtifactState, ArtifactAction>();
