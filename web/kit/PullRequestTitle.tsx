import type { ReactNode } from "react";
import type { PrInfo } from "../../src/kit/git.ts";
import { PageTitle } from "./PageTitle.tsx";
import { Text } from "./primitives/Text.tsx";

interface PullRequestTitleProps {
  pr: Pick<PrInfo, "owner" | "repo" | "number" | "title" | "url" | "author" | "baseRef" | "headRef">;
  badge?: ReactNode;
  revision?: string;
}

export function PullRequestTitle({ pr, badge, revision }: PullRequestTitleProps) {
  return (
    <>
      <PageTitle href={pr.url}>
        <Text tone="faint">{pr.owner}/{pr.repo}</Text>{" "}#{pr.number} {pr.title}
      </PageTitle>
      {badge}
      <Text tone="faint" mono small>
        {pr.baseRef} ← {pr.headRef} · {revision ? `${revision} · ` : ""}@{pr.author}
      </Text>
    </>
  );
}
