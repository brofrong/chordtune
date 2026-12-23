/** Splits names sorted by the alphabet into groups by the first letter; the rest go under «#». */
export function byLetter<T extends { name: string }>(
  items: readonly T[],
): { letter: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const first = item.name.trim().charAt(0).toUpperCase().replace("Ё", "Е");
    const letter = /\p{L}/u.test(first) ? first : "#";
    const group = groups.get(letter);
    if (group) {
      group.push(item);
    } else {
      groups.set(letter, [item]);
    }
  }
  return [...groups].map(([letter, group]) => ({ letter, items: group }));
}
