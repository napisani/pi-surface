# Comment drafts

GitHub comments exist only on PR reviews. A draft is a note from the user to the PR author, so write it in the user's voice: short, plain, specific to the line.

- One to three sentences: what is wrong, why it matters here, what to do. Name the concrete input or path that breaks.
- When the fix lives inside the anchored lines, add a `suggestion` block holding the replacement for exactly those lines (from `startLine` to `line`).
- Ask a question instead of asserting when the finding's confidence is Low.
- Skip greetings, praise, thanks, and restating the code.

Anchors must sit on a line inside one of the diff's hunks, on the side that line belongs to: RIGHT for added or unchanged lines at the head, LEFT for removed lines. A finding's primary location is the default anchor. When it falls outside the hunks, anchor to the nearest changed line that shows the problem and say so in `note`.

When a finding's file is outside the diff, leave `anchor` out: the draft becomes a PR-level comment on the PR's conversation. GitHub shows it with no file or line, so start the body with them (`path:start-end`) and end it with the permalink the request lists for that finding.
