import type { ReactNode } from "react";
import type { Severity } from "../../../src/kit/findings.ts";
import { cx } from "../cx.ts";
import css from "./Badge.module.css";

export type Tone = "neutral" | "link" | "ok" | "warn" | "err" | "info" | "muted" | "teal" | "violet" | "amber" | "amberFill";

const SEVERITY_TONE = { Critical: css.sevCritical, High: css.sevHigh, Medium: css.sevMedium, Low: css.sevLow } satisfies Record<Severity, string>;

export interface BadgeProps {
  tone?: Tone;
  severity?: Severity;
  mini?: boolean;
  title?: string;
  onClick?: () => void;
  children?: ReactNode;
}

export function Badge({ tone = "neutral", severity, mini, title, onClick, children }: BadgeProps) {
  const className = cx(css.badge, mini && css.mini, severity ? SEVERITY_TONE[severity] : tone !== "neutral" && css[tone]);
  return onClick ? (
    <button type="button" className={className} title={title} onClick={onClick}>
      {children}
    </button>
  ) : (
    <span className={className} title={title}>
      {children}
    </span>
  );
}
