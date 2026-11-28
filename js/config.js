// Names shown in the app. (The HTML pages, the guide and calculatedrisk.sty
// spell them out too; change those by hand.)
export const GAME_NAME = 'Calculated Risk'; // also the title of a game without \gametitle
export const FINAL_NAME = 'Fermat’s Last Round';

// The prefix for everything the app stores in the browser (saved games,
// preferences) and for the channel between its windows. Changing it makes
// the app forget saved games and preferences.
export const APP_ID = 'calculated-risk';

// Board settings. Everything that depends on board size reads from here.
export const BOARD = {
  // A game may have any number of categories; the board layout adapts.
  cluesPerCategory: 5,
  valueStep: 100, // row 1 = 100, row 2 = 200, ...

  // When true, every category must have exactly `cluesPerCategory` clues.
  // Set to false to accept categories of any length.
  enforceStandardSize: true,
};

// Players or teams on the setup screen.
export const TEAMS = {
  defaultNames: ['Leonhard Euler', 'Emmy Noether', 'Srinivasa Ramanujan'],
  max: 8, // the most the setup screen allows
  maxNameLength: 40,
};

// Optional music for Fermat’s Last Round: a YouTube video shown on the host
// screen while teams work on the final clue. It's off by default. To turn it
// on, set youtubeId to the ID of a video you have the right to play in class
// (the part after "v=" in a YouTube link), such as a royalty-free "thinking"
// track. With autoplay, it starts when you show the clue (you can pause it).
export const FINAL_MUSIC = {
  youtubeId: '',
  autoplay: true,
};

// MathJax versions of macros whose LaTeX definitions MathJax can't run
// (they rely on other packages or low-level TeX). One of these replaces a
// macro of the same name when a game or package defines it. With
// always: true, it is defined even when nothing defines it (\vv comes from
// esvect, which games often use without loading it themselves).
export const MATHJAX_MACROS = {
  vv: { def: '\\newcommand{\\vv}[1]{\\overrightarrow{#1}}', always: true },
};

export function clueValue(row) {
  return (row + 1) * BOARD.valueStep;
}
