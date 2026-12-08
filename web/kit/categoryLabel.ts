import type { Category } from "../../src/kit/git.ts";

export const CATEGORY_LABEL = { impl: "Implementation", test: "Tests", docs: "Docs", config: "Config" } satisfies Record<Category, string>;
