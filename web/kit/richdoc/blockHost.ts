// What a document gives its live blocks. The blocks render through portals
// inside the document, so they reach it through context.
import { createContext, useContext } from "react";
import type { Json } from "../../../src/host/decode.ts";
import type { DocComment } from "../../../src/kit/docComments.ts";
import type { BlockPin } from "../../../src/kit/docText.ts";
import type { Bundle } from "../../../src/kit/liveFences.ts";

export interface BlockHost {
  bundle(blockId: string): Promise<Bundle>;
  values(blockId: string): Readonly<Record<string, Json>> | undefined;
  /** False where the document takes no comments, e.g. an earlier version shown read-only. */
  commenting: boolean;
  /** Comments on this block, pinned or not. */
  comments(blockId: string): readonly DocComment[];
  focused: string | undefined;
  /** The block waiting for the user to click a point, if any. */
  pinning: string | undefined;
  setPinning(blockId: string | undefined): void;
  /** Opens a comment on the block, at a point when one is given. */
  comment(blockId: string, pin?: BlockPin): void;
  focus(commentId: string): void;
  saveValue(blockId: string, key: string, value: Json): void;
  send(blockId: string, text: string, data: Json): void;
}

export const BlockHostContext = createContext<BlockHost | null>(null);

export function useBlockHost(): BlockHost | null {
  return useContext(BlockHostContext);
}
