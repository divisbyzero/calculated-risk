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

// Music for Fermat’s Last Round: a small YouTube player on the host screen
// (not the board) while teams work on the final clue. youtubeId is the part
// after "v=" in a YouTube link; set it to '' to turn the music off. With
// autoplay off, click play when you want the music; set it to true to start
// the music when you show the clue (some browsers block that anyway).
export const FINAL_MUSIC = {
  youtubeId: 'N-l-HvvUbmc',
  autoplay: false,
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
