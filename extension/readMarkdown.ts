import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { SurfaceError } from "../src/host/workflow.ts";

const MAX_BYTES = 400_000;

/** Reads a command's explicitly named Markdown file, never a directory or stream. */
export async function readMarkdown(cwd: string, input: string): Promise<{ path: string; markdown: string }> {
  if (!/\.md(?:own|arkdown)?$/i.test(input)) {
    throw new SurfaceError("name a Markdown file (.md, .mdown or .markdown)");
  }
  const path = resolve(cwd, input);
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > MAX_BYTES) {
      throw new SurfaceError("choose a regular Markdown file no larger than 400 KB");
    }
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
    if (bytesRead > MAX_BYTES) {
      throw new SurfaceError("choose a Markdown file no larger than 400 KB");
    }
    const markdown = bytes.toString("utf8", 0, bytesRead);
    if (!markdown.trim() || markdown.includes("\0")) {
      throw new SurfaceError("the file must contain Markdown text");
    }
    return { path, markdown };
  } finally {
    await file.close();
  }
}
