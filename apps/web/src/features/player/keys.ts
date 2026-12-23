/** What `ownsSpaceKey` needs of a key event's target (an `Element`, or a stand-in in tests). */
export type KeyTarget = {
  tagName: string;
  isContentEditable?: boolean;
  getAttribute: (name: string) => string | null;
};

const SPACE_TAGS = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA"]);
const SPACE_ROLES = new Set([
  "button",
  "checkbox",
  "link",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "radio",
  "slider",
  "switch",
  "tab",
  "textbox",
]);

/**
 * Whether Space on this focused element already does something of its own (presses a button,
 * types a space, picks a row), so it must not also start or pause the song.
 */
export function ownsSpaceKey(target: KeyTarget | null): boolean {
  if (!target) {
    return false;
  }
  // Space does nothing on a range input: after a drag along the song it still starts and pauses.
  if (target.tagName === "INPUT" && target.getAttribute("type") === "range") {
    return false;
  }
  if (SPACE_TAGS.has(target.tagName) || target.isContentEditable) {
    return true;
  }
  if (target.tagName === "A" && target.getAttribute("href") !== null) {
    return true;
  }
  return SPACE_ROLES.has(target.getAttribute("role") ?? "");
}
