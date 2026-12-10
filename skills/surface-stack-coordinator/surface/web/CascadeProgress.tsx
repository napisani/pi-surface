import { Button } from "../../../../web/kit/primitives/Button.tsx";
import { usePending } from "../../../../web/kit/store.ts";
import type { Cascade } from "../state.ts";
import { usePost } from "./hooks.ts";
import css from "./StackPage.module.css";

export function CascadeProgress({ cascade }: { cascade: Cascade }) {
  const pending = usePending("stack.action");
  const post = usePost();
  const running = cascade.phase === "running";
  return (
    <section aria-live="polite" className={css.run}>
      <h2>
        {cascade.method === "merge" ? "Merge" : "Rebase"} cascade: {cascade.phase}
      </h2>
      <p>
        {cascade.index} of {cascade.steps.length} updated
        {cascade.steps[cascade.index] ? " · At #" + cascade.steps[cascade.index].number : ""}
      </p>
      <p>{cascade.note}</p>
      {running ? (
        <Button
          disabled={pending}
          onClick={() => void post({ type: "stop", id: cascade.id }, "stack.action")}
        >
          Stop further steps
        </Button>
      ) : null}
    </section>
  );
}
