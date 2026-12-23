import type { PartCommand } from "./use-part-editing";

type Press = Pick<
  KeyboardEvent,
  "key" | "code" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey"
>;

/** What a key does in a part; digits are read apart, for frets of two of them. */
export function partKey(event: Press): PartCommand | null {
  const { key, code, shiftKey: shift, altKey: alt } = event;
  const ctrl = event.ctrlKey || event.metaKey;
  if (ctrl) {
    // By the place on the keyboard, so it works in a Russian layout as well.
    switch (code) {
      case "KeyC":
        return { type: "copy" };
      case "KeyX":
        return { type: "cut" };
      case "KeyV":
        return { type: "paste" };
      case "KeyD":
        return { type: "again" };
      case "KeyA":
        return { type: "selectBar" };
    }
    if (key === "ArrowLeft" || key === "ArrowRight") {
      return {
        type: "move",
        by: key === "ArrowLeft" ? -1 : 1,
        bar: true,
        extend: shift,
      };
    }
    return null;
  }
  switch (key) {
    case "ArrowLeft":
    case "ArrowRight": {
      const by = key === "ArrowLeft" ? -1 : 1;
      return alt ? { type: "shift", by } : { type: "move", by, extend: shift };
    }
    case "ArrowUp":
    case "ArrowDown": {
      const by = key === "ArrowUp" ? 1 : -1;
      return alt
        ? { type: "string", by }
        : shift
          ? { type: "pitch", by }
          : { type: "voice", by: by === 1 ? -1 : 1 };
    }
    case "Delete":
    case "Backspace":
      return shift ? { type: "bars", action: "delete" } : { type: "delete" };
    case "Insert":
      return { type: "bars", action: "insert" };
    case "Escape":
      return { type: "clear" };
    case "Enter":
      return { type: "hit" };
    case ".":
      return { type: "dot" };
    case "+":
    case "=":
      return { type: "longer" };
    case "-":
      return { type: "shorter" };
    case "/":
      return { type: "triplet" };
  }
  if (alt) {
    return null;
  }
  switch (code) {
    case "KeyT":
      return { type: "tie" };
    case "KeyH":
      return { type: "effect", effect: "hammer" };
    case "KeyS":
      return { type: "effect", effect: "slide" };
    case "KeyB":
      return { type: "effect", effect: "bend" };
    case "KeyV":
      return { type: "effect", effect: "vibrato" };
    case "KeyP":
      return { type: "effect", effect: "palmMute" };
    case "KeyL":
      return { type: "effect", effect: "letRing" };
    case "KeyX":
      return { type: "effect", effect: "dead" };
    case "KeyR":
      return { type: "delete" };
    default:
      return null;
  }
}

/** Keys belong to a field while it has the focus, and to a sheet or a menu while it is open. */
export function isTyping(target: EventTarget | null): boolean {
  return (
    (target instanceof HTMLElement &&
      Boolean(
        target.closest("input, textarea, select, [contenteditable=true]"),
      )) ||
    document.querySelector(
      "[data-slot=sheet-content], [data-slot=popover-content], [data-slot=select-content]",
    ) !== null
  );
}
