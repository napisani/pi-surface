import type { Category } from "../../src/kit/git.ts";
import css from "./Category.module.css";
import { cx } from "./cx.ts";
import { CATEGORY_LABEL } from "./categoryLabel.ts";


export function CategoryTag({ category }: { category: Category }) {
  return <span className={cx(css.tag, css[category])}>{CATEGORY_LABEL[category]}</span>;
}
