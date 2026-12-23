import { z } from "zod";

/** The site's colour schemes a user can choose from in the profile. */
export const paletteSchema = z.enum([
  "plum",
  "dusk",
  "lavender",
  "rose",
  "mint",
]);

export type Palette = z.infer<typeof paletteSchema>;
