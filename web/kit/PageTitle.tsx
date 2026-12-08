import type { ReactNode } from "react";
import css from "./PageTitle.module.css";

export function PageTitle({ href, children }: { href?: string; children: ReactNode }) {
  return href
    ? <a className={css.title} href={href} target="_blank" rel="noreferrer">{children}</a>
    : <span className={css.title}>{children}</span>;
}
