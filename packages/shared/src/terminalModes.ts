// Programs set DEC private modes once, so a bounded output buffer can drop the sequence while the
// mode still applies. These track what was dropped, to put it back before a replay.
export interface TerminalModes {
  /** Modes away from their defaults, in the order they were last set. */
  readonly values: ReadonlyMap<number, boolean>;
  /** A sequence cut off at the end of the dropped text. */
  readonly unfinished: string;
}

export const DEFAULT_TERMINAL_MODES: TerminalModes = { values: new Map(), unfinished: "" };

// Setting one of a group replaces the others, and resetting any of them turns the group off:
// alternate screen, mouse reporting and mouse encoding.
const EXCLUSIVE_MODES = [
  [47, 1047, 1049],
  [9, 1000, 1002, 1003],
  [1005, 1006, 1015, 1016],
];
// The visible cursor starts on.
const MODES_ON_BY_DEFAULT = new Set([25]);
// Modes that stay until changed and are safe to set again. Each one is also reset for history
// inherited from an earlier process.
const RESTORED_MODES = new Set([
  ...MODES_ON_BY_DEFAULT,
  ...EXCLUSIVE_MODES.flat(),
  1,
  66,
  1004,
  2004,
]);
// Private set/reset, soft reset, full reset, and the two keypad controls.
const MODE_SEQUENCE = /\x1b(?:\[\?([0-9;]*)([hl])|(\[!p)|([c=>]))/g;
const UNFINISHED_SEQUENCE = /^\x1b(?:\[(?:\?[0-9;]{0,64}|!)?)?$/;

export function terminalModesAfter(modes: TerminalModes, dropped: string): TerminalModes {
  const text = modes.unfinished + dropped;
  const escape = text.lastIndexOf("\x1b");
  if (escape < 0) return modes.unfinished ? { values: modes.values, unfinished: "" } : modes;
  // Copied on the first change: most output only colours text.
  let values: Map<number, boolean> | undefined;
  const set = (mode: number, enabled: boolean) => {
    values ??= new Map(modes.values);
    const group = EXCLUSIVE_MODES.find((candidates) => candidates.includes(mode));
    for (const replaced of group ?? [mode]) values.delete(replaced);
    if (enabled !== MODES_ON_BY_DEFAULT.has(mode)) values.set(mode, enabled);
  };
  for (const [, parameters, final, softReset, control] of text.matchAll(MODE_SEQUENCE)) {
    if (control === "c") {
      values = new Map();
    } else if (control !== undefined) {
      set(66, control === "=");
    } else if (softReset !== undefined) {
      set(1, false);
      set(66, false);
      set(25, true);
    } else {
      for (const parameter of parameters!.split(";")) {
        const mode = Number(parameter);
        if (RESTORED_MODES.has(mode)) set(mode, final === "h");
      }
    }
  }
  const tail = text.slice(escape);
  return { values: values ?? modes.values, unfinished: UNFINISHED_SEQUENCE.test(tail) ? tail : "" };
}

/** The sequences that put a fresh emulator into these modes. */
export function terminalModesRestore(modes: TerminalModes): string {
  let restore = "";
  for (const [mode, enabled] of modes.values) restore += `\x1b[?${mode}${enabled ? "h" : "l"}`;
  return restore;
}
