import { setHashValues } from "../../../../web/kit/hooks/useHashState.ts";
import type { Mod, Platform } from "../catalog.ts";

export type View = "k" | "b" | "u" | "r";
export const VIEWS: readonly View[] = ["k", "b", "u", "r"];

/** Shows one key on the keyboard view. */
export function openKey(context: string, key: string, mods: readonly Mod[], platform: Platform): void {
  setHashValues({ view: "k", ctx: context, key, mods: mods.join("+"), os: platform });
}
