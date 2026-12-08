// What a fenced block in a document shows instead of its code.
import { LiveBlock } from "./LiveBlock.tsx";
import { Mermaid } from "./Mermaid.tsx";
import type { Fence } from "./richdoc/previews.ts";
import { VisualBody } from "./VisualBody.tsx";
import { WireframeView } from "./WireframeView.tsx";

export function FencePreview({ fence }: { fence: Fence }) {
  if (fence.kind === "error") {
    return <pre className="surface-doc-preview-error">{fence.error}</pre>;
  }
  if (fence.kind === "live") {
    return <LiveBlock kind={fence.live} id={fence.id} source={fence.source} />;
  }
  const { visual } = fence;
  if (visual.kind === "mermaid") {
    return <Mermaid source={visual.source} />;
  }
  return visual.kind === "wireframe" ? <WireframeView source={visual.source} /> : <VisualBody visual={visual} />;
}
