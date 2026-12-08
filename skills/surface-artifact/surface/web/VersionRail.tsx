// The artifact's versions in order, who made each, and which one is showing.
import { cx } from "../../../../web/kit/cx.ts";
import { Button } from "../../../../web/kit/primitives/Button.tsx";
import type { Version } from "../state.ts";
import css from "./VersionRail.module.css";
import { ago } from "./when.ts";

export interface VersionRailProps {
  versions: readonly Version[];
  /** The version on screen. */
  shown: number;
  onPick(n: number): void;
  onCopy(): void;
}

export function VersionRail({ versions, shown, onPick, onCopy }: VersionRailProps) {
  const version = versions.find((v) => v.n === shown);
  return (
    <div className={css.rail}>
      <ol className={css.ticks} aria-label="Versions">
        {versions.map((v) => (
          <li key={v.n}>
            <button type="button" className={cx(css.tick, v.by === "user" && css.mine, v.n === shown && css.on)} aria-current={v.n === shown ? "true" : undefined} title={`v${v.n} by ${v.by === "agent" ? "the agent" : "you"}: ${v.note}`} onClick={() => onPick(v.n)}>
              v{v.n}
            </button>
          </li>
        ))}
      </ol>
      {version ? (
        <p className={css.caption}>
          <span className={css.by}>{version.by === "agent" ? "Agent" : "You"}</span> {version.note} <span className={css.when}>{ago(version.at)}</span>
        </p>
      ) : null}
      <Button size="small" kind="ghost" onClick={onCopy}>
        Copy markdown
      </Button>
    </div>
  );
}
