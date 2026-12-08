// The page every workflow runs in: the state stream, the store, the header
// when nothing is loaded, toasts, and the outer error boundary.
// The global theme loads first so component modules override its element styles.
import "./theme.css";
import { useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import { PageHeader } from "./PageHeader.tsx";
import { KeyboardProvider } from "./KeyboardProvider.tsx";
import { EmptyState } from "./primitives/EmptyState.tsx";
import css from "./shell.module.css";
import { fetchPost, type PageStatus, SurfaceProvider, type PageStore } from "./store.ts";
import { toast } from "./toast.ts";
import { Toaster } from "./Toaster.tsx";

export interface WorkflowMount<S> {
  /** The workflow's root, rendered once the state has something to show. */
  Page: ComponentType;
  brand: string;
  /** What to show before the agent loads anything. */
  empty: string;
  loaded(state: S): boolean;
  /** Changes when the code the page shows changes; blob and diff caches key on it. */
  revisionKey?(state: S): string;
}

export function PageMain({ className, children }: { className?: string; children?: ReactNode }) {
  return <main className={className ? `${css.main} ${className}` : css.main}>{children}</main>;
}

function Shell<S>({ store, mount }: { store: PageStore<S>; mount: WorkflowMount<S> }) {
  const read = () => {
    const state = store.get();
    return state !== null && mount.loaded(state);
  };
  const loaded = useSyncExternalStore(store.subscribe, read, read);
  const { Page } = mount;
  return loaded ? (
    <Page />
  ) : (
    <>
      <PageHeader brand={mount.brand} />
      <PageMain>
        <EmptyState title="Nothing loaded yet.">{mount.empty}</EmptyState>
      </PageMain>
    </>
  );
}

export function WorkflowRoot<S>({ store, mount, status }: {
  store: PageStore<S>;
  mount: WorkflowMount<S>;
  status: PageStatus;
}) {
  return (
    <SurfaceProvider store={store} status={status} post={fetchPost(status, toast)}>
      <ErrorBoundary name="page">
        <KeyboardProvider><Shell store={store} mount={mount} /></KeyboardProvider>
      </ErrorBoundary>
      <Toaster />
    </SurfaceProvider>
  );
}
