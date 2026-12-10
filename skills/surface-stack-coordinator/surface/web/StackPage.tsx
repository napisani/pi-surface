import { useState } from "react";
import { PageHeader } from "../../../../web/kit/PageHeader.tsx";
import { PageMain } from "../../../../web/kit/shell.tsx";
import { RefreshButton } from "../../../../web/kit/RefreshButton.tsx";
import { Button } from "../../../../web/kit/primitives/Button.tsx";
import { useHashState } from "../../../../web/kit/hooks/useHashState.ts";
import { useCommands } from "../../../../web/kit/keyboardContext.ts";
import { useDraft, usePending } from "../../../../web/kit/store.ts";
import { StackPageLinks } from "./StackPageLinks.tsx";
import { CascadeProgress } from "./CascadeProgress.tsx";
import { nextStep, type Method } from "../state.ts";
import { useSelect, usePost } from "./hooks.ts";
import css from "./StackPage.module.css";

export function StackPage() {
  const state = useSelect((s) => s);
  const { rows, repo, cascade, trunk } = state;
  const [selected, select] = useHashState("pr", "");
  const row =
    rows.find((pr) => String(pr.number) === selected) ??
    rows.find((pr) => pr.state === "OPEN") ??
    rows[0];
  const index = rows.indexOf(row);
  const suffix = rows.slice(index);
  const [prompt, setPrompt] = useDraft(repo + "#" + row.number + ":prompt");
  const [supplement, setSupplement] = useDraft(repo + "#" + row.number + ":cascade");
  const [method, setMethod] = useState<Method>("merge");
  const running = cascade?.phase === "running";
  const pending = usePending("stack.action");
  const post = usePost();
  const disabled =
    pending ||
    (running && cascade.steps[cascade.index]?.number === row.number) ||
    !row.owner ||
    row.state !== "OPEN";
  const dispatch = (task: "feedback" | "review" | "prompt") =>
    post(
      { type: "dispatch", repo, number: row.number, task, text: task === "prompt" ? prompt : "" },
      "stack.action",
    );
  useCommands([
    {
      id: "stack.next",
      label: "Next PR in stack",
      keys: ["]p"],
      disabled: index === rows.length - 1 ? "Last PR" : undefined,
      run: () => select(String(rows[index + 1].number)),
    },
    {
      id: "stack.previous",
      label: "Previous PR in stack",
      keys: ["[p"],
      disabled: !index ? "First PR" : undefined,
      run: () => select(String(rows[index - 1].number)),
    },
  ]);
  return (
    <>
      <PageHeader
        brand="Stack coordinator"
        title={repo}
        actions={
          <RefreshButton
            commandId="stack.refresh"
            label="Refresh status"
            pending={pending}
            onRefresh={() => void post({ type: "refresh" }, "stack.action")}
          />
        }
      />
      <PageMain className={css.page}>
        <nav aria-label="PR landing order" className={css.rail}>
          <h2>Landing order</h2>
          <p>
            {rows.filter((pr) => pr.state === "MERGED").length} of {rows.length} landed on{" "}
            <code>{trunk}</code>
          </p>
          <ol>
            {rows.map((pr) => (
              <li key={pr.number}>
                <button
                  type="button"
                  onClick={() => select(String(pr.number))}
                  aria-current={pr === row ? "step" : undefined}
                >
                  <span>
                    #{pr.number}　{pr.title}
                  </span>
                  <small>{nextStep(pr, trunk, rows)}</small>
                </button>
                <StackPageLinks row={pr} />
              </li>
            ))}
          </ol>
          <p>
            Checked{" "}
            <time dateTime={state.updated}>{new Date(state.updated).toLocaleTimeString()}</time>
          </p>
        </nav>
        <div className={css.detail}>
          {cascade ? <CascadeProgress cascade={cascade} /> : null}
          <section>
            <a
              href={`https://github.com/${repo}/pull/${row.number}`}
              target="_blank"
              rel="noreferrer"
            >
              PR #{row.number} on GitHub ↗
            </a>
            <h1>{row.title}</h1>
            <p>
              <code>{row.head}</code> into <code>{row.base}</code>
            </p>
            <h2>{nextStep(row, trunk, rows)}</h2>
            <dl className={css.facts}>
              {Object.entries({
                Checks: row.ci,
                Review: row.decision,
                "Unresolved threads": row.threads,
                Conflicts: row.conflicts,
                "Merge gate": row.mergeState,
                "Merge queue": row.queuePosition ?? "Not queued",
                Status: row.draft ? "Draft" : row.state,
              }).map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section>
            <h2>Owning session</h2>
            <p>
              {row.owner ? (
                <>
                  <strong>{row.owner.session}</strong> · {row.owner.agent}
                  <br />
                  <code>{row.owner.path}</code>
                </>
              ) : (
                row.ownerIssue
              )}
            </p>
            <div className={css.controls}>
              <Button disabled={disabled} onClick={() => void dispatch("review")}>
                Open live diff
              </Button>
              <Button disabled={disabled} onClick={() => void dispatch("feedback")}>
                Triage PR feedback
              </Button>
            </div>
            <label>
              Prompt for #{row.number}
              <textarea
                rows={2}
                maxLength={16000}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </label>
            <Button
              disabled={disabled || !prompt.trim()}
              onClick={async () => {
                if (await dispatch("prompt")) {
                  setPrompt("");
                }
              }}
            >
              Send prompt
            </Button>
            <p role="status">{state.lastAction}</p>
          </section>
          <section>
            <h2>Update from here</h2>
            <p>{suffix.map((pr) => "#" + pr.number).join(" → ")} · one parent update at a time</p>
            <label>
              Method{" "}
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value === "rebase" ? "rebase" : "merge")}
              >
                <option value="merge">Merge parent</option>
                <option value="rebase">Rebase onto parent</option>
              </select>
            </label>
            <label>
              Instructions for every step (optional)
              <textarea
                rows={2}
                maxLength={16000}
                value={supplement}
                onChange={(e) => setSupplement(e.target.value)}
              />
            </label>
            <Button
              kind="primary"
              disabled={
                disabled || running || suffix.some((pr) => !pr.owner || pr.state !== "OPEN")
              }
              onClick={() =>
                void post(
                  { type: "cascade", repo, number: row.number, method, text: supplement },
                  "stack.action",
                )
              }
            >
              Start {method} cascade from #{row.number}
            </Button>
            {suffix.some((pr) => !pr.owner || pr.state !== "OPEN") ? (
              <p>Every PR in the selected range must be open and have an owning session.</p>
            ) : null}
          </section>
        </div>
      </PageMain>
    </>
  );
}
