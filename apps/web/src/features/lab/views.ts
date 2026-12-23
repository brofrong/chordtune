export const LAB_VIEWS = [
  "river",
  "circle",
  "score",
  "words",
  "change",
] as const;
export type LabView = (typeof LAB_VIEWS)[number];
