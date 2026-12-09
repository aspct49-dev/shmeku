/**
 * Kick profile pictures, by Kick name: what a page is handed so it can draw a
 * face beside each name on it. The keys are lower-cased names. A name that is
 * not there is drawn as its first letter instead.
 *
 * Types and one lookup only, so server pages and browser components can both
 * import this file. The pictures are found by ../server/faces.ts.
 */
export type Faces = Record<string, string>;

export const faceOf = (faces: Faces | undefined, name: string): string | null => faces?.[name.trim().toLowerCase()] ?? null;
