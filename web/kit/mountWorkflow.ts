import { createElement } from "react";
import { createRoot } from "react-dom/client";
import type { ServerEvent } from "../../src/host/server.ts";
import { WorkflowRoot, type WorkflowMount } from "./shell.tsx";
import { createStore, PageStatus } from "./store.ts";

/** Connects to the workflow's state stream and renders its page. */
export function mountWorkflow<S>(mount: WorkflowMount<S>): void {
  const store = createStore<S>(mount.revisionKey);
  const status = new PageStatus();
  const source = new EventSource("events");
  source.onopen = () => status.setConn("live");
  source.onerror = () => status.setConn("down");
  source.onmessage = (event) => {
    // SAFETY: the page's own server sends only ServerEvents over this workflow's state.
    const message = JSON.parse(event.data) as ServerEvent<S>;
    try {
      if (message.type === "STATE_SNAPSHOT") {
        store.set(message.snapshot);
      } else {
        store.apply(message.delta);
      }
    } catch (error) {
      // The store kept its last good state; the next snapshot, sent on reconnect, recovers.
      // oxlint-disable-next-line no-console -- a bad delta is a bug; the console is where it can be read before the reload
      console.error("surface: could not apply a state change", error);
      status.setConn("down");
      source.close();
      setTimeout(() => window.location.reload(), 1500);
    }
  };
  createRoot(document.getElementById("app")!).render(createElement(WorkflowRoot<S>, { store, mount, status }));
}
