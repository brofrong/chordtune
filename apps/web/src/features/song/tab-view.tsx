/** A tab typed with dashes and numbers, shown as it is written. */
export function TabView({ lines }: { lines: string[] }) {
  return (
    <pre className="overflow-x-auto rounded-xl border border-border bg-surface p-3 font-mono text-xs leading-5">
      {lines.join("\n")}
    </pre>
  );
}
