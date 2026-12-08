// The Walkthrough tab: an overview of the change, then one step at a time, each above its code.
import { useCallback, useMemo, useRef, useState } from "react";
import { AgentComposer } from "../AgentComposer.tsx";
import { anchorOf, type CodeRef as CodeRefValue, type Rev } from "../../../src/kit/code.ts";
import { CodeRef, type DiffStyle } from "../CodeRef.tsx";
import { useHashState } from "../hooks/useHashState.ts";
import { useStoredState } from "../hooks/useStoredState.ts";
import { AskRow } from "../primitives/AskRow.tsx";
import { Banner } from "../primitives/Banner.tsx";
import { Button } from "../primitives/Button.tsx";
import { EmptyState } from "../primitives/EmptyState.tsx";
import { Panel } from "../primitives/Panel.tsx";
import { Segmented } from "../primitives/Segmented.tsx";
import { TaskBar } from "../primitives/TaskBar.tsx";
import { Text } from "../primitives/Text.tsx";
import { SecondOpinion } from "../SecondOpinion.tsx";
import { usePending } from "../store.ts";
import { TaskBanner } from "../TaskBanner.tsx";
import { Tour } from "../Tour.tsx";
import type { ReviewState } from "../../../src/kit/review/state.ts";
import type { TourStep } from "../../../src/kit/tour.ts";
import { useMode, usePost, useReview } from "./hooks.ts";
import { sideRev } from "./lineItems.ts";
import { useNav } from "./nav.ts";
import { QuestionCard } from "./QuestionCard.tsx";
import { TourOverview } from "./TourOverview.tsx";

const selectTour = (s: ReviewState) => s.walkthrough;
const selectOpinions = (s: ReviewState) => s.opinions;
const selectReviewer = (s: ReviewState) => s.reviewer;
const WALKTHROUGH_TARGET = { kind: "walkthrough", id: "tour", label: "the walkthrough" };
const selectQuestions = (s: ReviewState) => s.questions;
const selectFiles = (s: ReviewState) => s.files;
const DIFF_STYLES = [
  { id: "split", label: "split" },
  { id: "unified", label: "unified" },
] as const;

interface Annotating {
  stepId: string;
  index: number;
  ref: CodeRefValue;
}

const refText = (r: CodeRefValue) => `@${r.path}:${r.startLine}-${r.endLine} (${r.rev})`;

function generateLabel(running: boolean, written: boolean): string {
  if (running) {
    return "Writing…";
  }
  return written ? "Regenerate" : "Generate walkthrough";
}

interface StepRefProps {
  stepId: string;
  index: number;
  codeRef: CodeRefValue;
  diffRev: Rev;
  diffStyle: DiffStyle;
  inDiff: boolean;
  annotating?: CodeRefValue;
  setAnnotating(value: Annotating | undefined): void;
}

/** One range of a step: its focused diff, and the line annotation started on it. */
function StepRef({ stepId, index, codeRef, diffRev, diffStyle, inDiff, annotating, setAnnotating }: StepRefProps) {
  const post = usePost();
  const nav = useNav();
  const annotate = useCallback((ref: CodeRefValue) => setAnnotating({ stepId, index, ref }), [setAnnotating, stepId, index]);
  return (
    <>
      <CodeRef
        codeRef={codeRef}
        focused
        diffStyle={diffStyle}
        diffRev={diffRev}
        label={codeRef.rev === "base" ? "before" : ""}
        onOpen={inDiff ? () => nav.jumpTo(anchorOf(codeRef)) : undefined}
        onAnnotate={annotate}
      />
      {annotating ? (
        <Panel>
          <strong>
            {annotating.path}:{annotating.startLine}
            {annotating.endLine > annotating.startLine ? `–${annotating.endLine}` : ""} ({annotating.rev})
          </strong>
          <AskRow
            placeholder="Ask about these lines…"
            label="Send to Pi"
            pendingKey="line-annotation"
            onSend={async (text) => {
              const sent = await post({ type: "question.ask", stepId, ref: annotating, text }, "line-annotation");
              if (sent) {
                setAnnotating(undefined);
              }
              return sent;
            }}
          />
          <Button size="small" onClick={() => setAnnotating(undefined)}>
            Cancel
          </Button>
        </Panel>
      ) : null}
    </>
  );
}

function StepQuestions({ step }: { step: TourStep }) {
  const post = usePost();
  const conversation = useRef<HTMLDivElement>(null);
  const questions = useReview(selectQuestions);
  const stepQuestions = useMemo(() => questions.filter((q) => q.stepId === step.id), [questions, step.id]);
  return (
    <div ref={conversation} tabIndex={-1}>
      <h3>Questions about this step</h3>
      <AgentComposer id="review.walkthrough" prepare={() => ({ key: `step:${step.id}`, label: step.title, reference: step.refs.map(refText).join(" "), ask: (text) => post({ type: "question.ask", stepId: step.id, text }, `step-${step.id}`), onSent: () => conversation.current?.focus() })} />
      {stepQuestions.map((q) => (
        <QuestionCard key={q.id} question={q} />
      ))}
      <AskRow key={step.id} placeholder="Ask the agent about this step…" pendingKey={`step-${step.id}`} onSend={(text) => post({ type: "question.ask", stepId: step.id, text }, `step-${step.id}`)} />
      <Text tone="faint" small>
        Click + beside a line in the code above to ask about those lines.
      </Text>
    </div>
  );
}

export function WalkthroughTab() {
  const post = usePost();
  const nav = useNav();
  const mode = useMode();
  const tour = useReview(selectTour);
  const opinions = useReview(selectOpinions);
  const reviewer = useReview(selectReviewer);
  const files = useReview(selectFiles);
  const starting = usePending("tour");
  const [focus, setFocus] = useState("");
  const [annotating, setAnnotating] = useState<Annotating>();
  const [diffStyle, setDiffStyle] = useStoredState<DiffStyle>("review:diffStyle", "split");
  const [stepParam, setStep] = useHashState("step", "0");
  const running = tour.status === "running";
  const steps = tour.steps;
  // Sessions saved before steps held several ranges replay steps without refs.
  const outdated = steps.some((s) => !Array.isArray(s.refs));
  const at = Math.min(Math.max(Number(stepParam) || 0, 0), steps.length);
  const go = useCallback((i: number) => setStep(String(Math.max(0, Math.min(steps.length, i)))), [setStep, steps.length]);
  const step = at > 0 ? steps[at - 1] : undefined;
  const paths = useMemo(() => new Set(files.map((f) => f.path)), [files]);
  const diffRev = sideRev(mode, "RIGHT");
  const first = step?.refs.find((r) => paths.has(r.path));
  return (
    <>
      <TaskBar title={tour.title ?? "Walkthrough"} sub="The agent explains why the change exists, then walks you through its code one idea at a time.">
        <input placeholder="Optional focus, e.g. the data flow" value={focus} onChange={(e) => setFocus(e.target.value)} />
        <Button kind="primary" disabled={running || starting} onClick={() => void post({ type: "walkthrough.run", focus }, "tour")}>
          {generateLabel(running, steps.length > 0)}
        </Button>
      </TaskBar>
      <TaskBanner task={tour} running="The agent is reading the changes and writing the walkthrough." failed="Walkthrough failed" onStop={() => void post({ type: "task.stop", task: "walkthrough" })} />
      {!steps.length && !running ? <EmptyState title="No walkthrough yet.">Click Generate walkthrough to get the change explained step by step.</EmptyState> : null}
      {outdated ? <Banner tone="warn">This walkthrough was written in an older format. Click Regenerate to see it.</Banner> : null}
      {steps.length && !outdated ? (
        <>
          <Tour
            steps={steps}
            at={at}
            go={go}
            overview={<TourOverview tour={tour} files={files} go={go} />}
            codeTools={<Segmented options={DIFF_STYLES} value={diffStyle} onChange={setDiffStyle} />}
            renderRef={(ref, index) =>
              step ? (
                <StepRef
                  stepId={step.id}
                  index={index}
                  codeRef={ref}
                  diffRev={diffRev}
                  diffStyle={diffStyle}
                  inDiff={paths.has(ref.path)}
                  annotating={annotating?.stepId === step.id && annotating.index === index ? annotating.ref : undefined}
                  setAnnotating={setAnnotating}
                />
              ) : null
            }
            extras={step ? <StepQuestions step={step} /> : null}
            openCode={first ? () => nav.jumpTo(anchorOf(first)) : undefined}
          />
          {running ? null : <SecondOpinion target={WALKTHROUGH_TARGET} opinions={opinions} defaults={reviewer} />}
        </>
      ) : null}
    </>
  );
}
