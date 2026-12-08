# Try the keybinding catalog

This example has one terminal context and three bindings. It reads
[its binding source](keys.json), so editing that source changes the catalog
on refresh. It does not change your actual terminal bindings.

From the example directory, run `node extract.mjs` to see the catalog JSON.
To open it in Pi:

```text
/skill:surface-keybindings Show the bundled example
```

Select Ctrl and Shift, then look at T, W and F. Select another key to see
what an unbound chord looks like. Adapt `extract.mjs` and
[the catalog format](../catalog.md) when adding a project extractor.
