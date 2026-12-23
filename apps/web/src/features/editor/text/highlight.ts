export type Token = { text: string; kind: "chord" | "sign" | "head" | null };

const HEAD_RE = /^\s*\[[^\]]*\]/;
const TOKEN_RE = /\$\{[^}]*\}|\{[^}]*\}|\\[a-z]+|\||@[A-P]\b|"[^"]*"/g;

/** The parts of a line of the song text worth a colour: chords, headers and signs. */
export function highlight(line: string): Token[] {
  const tokens: Token[] = [];
  let from = 0;
  const head = HEAD_RE.exec(line)?.[0];
  if (head) {
    tokens.push({ text: head, kind: "head" });
    from = head.length;
  }
  for (const match of line.slice(from).matchAll(TOKEN_RE)) {
    const at = (head?.length ?? 0) + match.index;
    if (at > from) {
      tokens.push({ text: line.slice(from, at), kind: null });
    }
    tokens.push({
      text: match[0],
      kind: match[0].startsWith("${") ? "chord" : "sign",
    });
    from = at + match[0].length;
  }
  if (from < line.length) {
    tokens.push({ text: line.slice(from), kind: null });
  }
  return tokens;
}
