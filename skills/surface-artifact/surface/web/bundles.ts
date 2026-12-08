// Fetches a live TSX block's bundle from the session's bundle route.
import { Type } from "typebox";
import { Value } from "typebox/value";
import type { Bundle } from "../../../../src/kit/liveFences.ts";
import { fetchText } from "../../../../web/kit/hooks/fetchText.ts";

const BundleSchema = Type.Union([Type.Object({ ok: Type.Literal(true), js: Type.String() }), Type.Object({ ok: Type.Literal(false), error: Type.String() })]);

/** The bundle function for one artifact, at one version when an older one is shown. */
export function bundleFetcher(slug: string, version: number | undefined): (block: string) => Promise<Bundle> {
  return async (block) => {
    const query = new URLSearchParams({ slug, block });
    if (version) {
      query.set("v", String(version));
    }
    const parsed: unknown = JSON.parse(await fetchText(`r/bundle?${query}`));
    if (!Value.Check(BundleSchema, parsed)) {
      throw new Error("the bundle route sent something unexpected");
    }
    return parsed;
  };
}
