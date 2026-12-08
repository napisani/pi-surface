// The keyboard drawn on the page: catalog key names by row, with widths in
// key units. A key without a name is a modifier the catalog never binds.

export interface KeyCap {
  key?: string;
  label: string;
  width?: number;
}

const k = (key: string, label = key, width = 1): KeyCap => ({ key, label, width });
const mod = (label: string, width: number): KeyCap => ({ label, width });
const keys = (text: string) => [...text].map((c) => k(c));

export const ROWS: readonly KeyCap[][] = [
  [k("Escape", "Esc"), mod("", 9), k("Print"), k("Home"), k("End"), k("Delete", "Del")],
  [...keys("`1234567890-="), k("Backspace", "Bksp", 2)],
  [k("Tab", "Tab", 1.5), ...keys("QWERTYUIOP[]"), k("\\", "\\", 1.5)],
  [k("Caps Lock", "Caps", 1.75), ...keys("ASDFGHJKL;'"), k("Return", "Return", 2.25)],
  [mod("Shift", 2.25), ...keys("ZXCVBNM,./"), mod("Shift", 2.75)],
  [k("Fn"), k("Left Ctrl", "Ctrl", 1.25), mod("Alt", 1.25), k("Left Super", "Super", 1.25), k("Space", "Space", 5.5), k("Right Alt", "Alt", 1.25), k("Left", "←"), k("Down", "↓"), k("Up", "↑"), k("Right", "→")],
];

export const PLACED = new Set(ROWS.flat().flatMap((c) => (c.key ? [c.key] : [])));
