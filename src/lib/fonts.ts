import { Outfit, Rye, Titan_One } from 'next/font/google';

/**
 * The type system:
 *
 *   Titan One   the chunky cartoon lettering: the wordmark, titles, figures
 *   Rye         the wanted posters, and nothing else
 *   Outfit      all running text, labels and buttons
 */
const display = Titan_One({ weight: '400', subsets: ['latin'], variable: '--font-display', display: 'swap' });
const poster = Rye({ weight: '400', subsets: ['latin'], variable: '--font-poster', display: 'swap' });
// Outfit is a variable font: no weight list, so every weight from 100 to 900 is there.
const text = Outfit({ subsets: ['latin'], variable: '--font-text', display: 'swap' });

export const FONT_VARIABLES = `${display.variable} ${poster.variable} ${text.variable}`;
