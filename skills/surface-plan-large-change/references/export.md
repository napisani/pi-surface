# Exporting slices

The user exports approved slices to one tracker: **beads** for local agent swarms, **Linear** for work a cross-functional team follows. The plan stays the source of truth for what each slice is; the tracker is where the work is picked up and closed.

An export is a **sync**. The message lists the epic and each slice's ticket the plan already records: update those in place, create only what is missing, and record new ids with `surface_plan_tickets`. A slice already `done` gets no new ticket.

## Both trackers

- **One epic for the plan.** Title: the plan's title. Description: the destination, the out-of-scope list, and the plan's `map.md` path.
- **One ticket per slice, under the epic.** Title: the slice's title. Description: the slice's brief file (`slices/S<n>.md`), which already carries the deliverable, acceptance criteria, touches, decisions, brief, and the line telling whoever builds it how to report back.
- **Dependencies become blockers.** When S3 depends on S1, S3's ticket is blocked by S1's.
- **Record, then reply.** Call `surface_plan_tickets` with the epic and every new or changed ticket, URLs included when the tracker gives them. Then tell the user what was created, what was updated, and the ticket to start with.
- **Removed slices.** A ticket whose slice no longer exists stays open; name it in your reply and ask before closing it.

## beads

Run `bd` in the plan's worktree. If `bd where` finds no workspace, stop and ask whether to run `bd init` there; suggest `bd init --stealth` when the repository's team does not use beads, since it keeps every beads file out of commits.

```bash
bd create "<plan title>" -t epic -d "<destination, out of scope, map.md path>" --silent
bd create "<slice title>" -t task --parent <epic> --body-file <plan dir>/slices/S<n>.md --silent
bd dep add <ticket of the dependent slice> <ticket it depends on>
bd update <ticket> --title "<slice title>" --body-file <plan dir>/slices/S<n>.md   # on a sync
```

Label HIL slices `hil` (`--labels hil`) so an agent pulling work with `bead-pop-next-work` leaves them to a person. beads issues have no URL; record ids only.

## Linear

On the first export, ask in one message which team the issues belong to, and whether the epic is a **project** (the default: cross-functional work gets project updates and milestones there) or a **parent issue** in an existing project. Use the Linear MCP tools: `save_project` or `save_issue` for the epic, then `save_issue` per slice with `project` or `parentId`, and `blockedBy` for dependencies.

Write the ticket's visible description for the people in that project: the deliverable and the acceptance criteria. Put the rest of the brief in a collapsible section at the end, where agents read it:

```markdown
+++ Agent notes

<the brief file, from "## Touches" on>

+++
```

Record each issue's identifier (e.g. `ENG-124`) and URL, and the project's slug or the parent issue's identifier as the epic.
