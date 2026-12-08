import { mountWorkflow } from "../../../../web/kit/mountWorkflow.ts";
import type { ArtifactState } from "../state.ts";
import { ArtifactPage } from "./ArtifactPage.tsx";

mountWorkflow<ArtifactState>({
  Page: ArtifactPage,
  brand: "artifact",
  empty: "Open an artifact or use /surface annotate to review a document.",
  loaded: (state) => Object.keys(state.annotations ?? {}).length > 0 || state.open.some((slug) => state.artifacts[slug] !== undefined),
});
