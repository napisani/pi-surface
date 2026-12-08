import type { CodeViewAnnotationArgs } from "@pierre/diffs/react";
import { createElement } from "react";
import type { LineItemRef } from "../diffItems.ts";
import { LineItem } from "./LineItem.tsx";

/** CodeView requires a stable callback for the life of the page. */
export function renderLineItem(...[annotation]: CodeViewAnnotationArgs<LineItemRef>) {
  return createElement(LineItem, { item: annotation.metadata });
}
