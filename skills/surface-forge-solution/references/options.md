# Writing Forge options

Every design question goes to the page. Never ask a design question in plain text. [Deliver it](#deliver-it) says how the page carries each part.

1. **A clear, pointed question.** One decision, phrased so each option is a direct answer. No preamble, no bundled sub-questions. The header is a short tag for the decision.
2. **Trade-offs on every option.** State what the answer buys and what it costs, across the dimensions this particular decision actually trades between — pick from simplicity, correctness, accuracy, reliability, robustness, durability, redundancy, performance, operability, reversibility, blast radius, testability, and anything else that applies. Name only the dimensions where the options differ; a dimension that is equal everywhere is noise. Be concrete ("one more table, but retries become idempotent") rather than adjectival ("more robust"). Keep every option to the same dimensions so they compare line for line.
3. **Pros and cons on every option.** Alongside the trade-offs, a bulleted **Pros** list and a bulleted **Cons** list: one short, concrete point per bullet, judged against the other options in this question. Every option gets at least one of each. They make the trade-offs scannable; the trade-off dimensions, scores, and visuals all stay.
4. **Visuals on every option.** Every option shows what choosing it means in its lens visuals. Pick the views below that make the difference obvious, and give every option the same views:
   - a `diff` against the current code when the change is to something that already exists. Read the files first; a diff names only files that exist or are marked new.
   - a sequence diagram when it is about interactions, call order, or where a failure surfaces;
   - an ER diagram plus example data and an example query when it changes a data model, storage, or a cache;
   - interface or type definitions in code when it is about a contract;
   - a call tree or ASCII flow when it is about control flow, ownership, or where a seam goes;
   - a file tree when it is about module boundaries;
   - a data table when it is about the shape of data or a side-by-side comparison;
   - an `archDiff` when it changes which components exist or how they connect, a `matrix` when options are measured against criteria, a `stateMachine` when it is about states and transitions, and a `wireframe` when it changes a screen.
5. **Spec impact.** Say what the option does to the spec, and to the RFC when one is requested: sections it adds or changes, decisions it unlocks, and any new subsystem or platform obligation. Score that impact along the session's [spec dimensions](#spec-dimensions).
6. **Plain language.** The user reads every word of a question once, cold. Write questions, option descriptions, pros, cons, score reasons, impact lines, and `look` lines with short sentences and concrete words. Cut filler and inflated claims, then check them against these rules:
   - An option description is one or two whole sentences, at most 280 characters: what changes, and what it costs. No flag names, file names, or internal terms the user has not seen in this session unless the sentence defines them. Each pro or con is at most 100 characters; the page rejects longer ones.
   - Name the concrete thing, not the idea: "copies every exported parent variable into the child" beats "inherits the ambient environment by default".
   - Pros, cons, and score reasons are short phrases a reader can compare, not sentences that restate the option.
   - Define a term the first time it appears in a question. Reuse the same word for the same thing across questions.
   - Re-read each option description as if you had not seen the code. If it needs two passes, rewrite it.

Lead with the recommended option and make its trade-offs say why it wins here. Don't pad with options you would never pick.

### Deliver it

Post each round with one `surface_forge_ask` call carrying all of its questions. The tool's parameter descriptions define the fields.

- Give each question stable id `D1`, `D2`, … in the order decisions are first asked.
- Choose 2–4 lenses from the views above and fill every lens for every option, or use kind `na` with the reason.
- Turn the trade-off dimensions into `dimensions`, and score every option 1–5 against the others with a one-line reason.
- Put the bullets in `pros` and `cons`, one string per bullet.
- Put spec impact in `impact` and `specDelta` on every option, keyed by [spec dimension](#spec-dimensions) id. The page's Overview tab adds these up across the decided questions, so an option without them counts as no change.
- Flag the recommendation with `recommended: true`, keeping the label to the option's name.
- The turn ends after `surface_forge_ask`. Answers and defers come back together as one `Surface · forge · round N complete` message once every question in the round is settled; that message is the round's answer. Follow-ups and revisits arrive as they happen.
- A `Surface · forge · revisit` message reopens a decision: re-ask it with `surface_forge_ask` under the same id and name the later decisions it puts back up for review.
- Decisions are recorded on the page. If the user decides in chat, ask them to submit it on the page so the Overview stays complete.

### Spec dimensions

The Overview's net-effect chart sums every decided option's `specDelta` along the session's **spec dimensions**: the axes this particular solution's spec moves along. Each session derives its own from the problem being forged; they are a set you build, not a menu you pick from.

- **First round:** declare 3–6 with `specDimensions` on `surface_forge_ask`, each an axis a reviewer of *this* spec would weigh. Implementation size, runtime cost, operational complexity, platform obligations and secret exposure fit one past session; a cache design might weigh staleness and memory, a data migration downtime and rollback cost, a public API compatibility and surface area.
- **Every later round:** when a question stretches the design into an axis the set misses, declare the new dimension in that round's `surface_forge_ask`. Options from earlier rounds count as zero on it. Re-declaring an id renames or re-describes it.
- **Direction:** mark a dimension `benefit` when a positive delta is a gain (coverage, isolation, secrets removed); the default `cost` reads a positive delta as more work or risk. The chart colors gains green either way.
