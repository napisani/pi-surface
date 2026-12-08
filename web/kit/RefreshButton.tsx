import { useCommands } from "./keyboardContext.ts";
import { Button } from "./primitives/Button.tsx";

interface RefreshButtonProps {
  commandId: string;
  label: string;
  title?: string;
  pending: boolean;
  onRefresh(): void;
}

export function RefreshButton({ commandId, label, title, pending, onRefresh }: RefreshButtonProps) {
  useCommands([{ id: commandId, label, keys: ["<leader>e"], disabled: pending ? "Refreshing" : undefined, run: onRefresh }]);
  return <Button size="small" title={title} disabled={pending} onClick={onRefresh}>↻ Refresh</Button>;
}
