# Calculated Risk

*A math review game for the classroom.*

Teams choose clues from a board of categories and point values and respond in
the form of a question. Clues are written in LaTeX and typeset with MathJax.
The teacher runs the game from a **host window** that shows the correct
responses and keeps score, while a **board window** on the projector shows
only what the class should see. The same LaTeX file also compiles to printable
handouts.

It's a static website (plain HTML, CSS and JavaScript, with no server code and
no build step), so it can be hosted anywhere that serves files, such as GitHub
Pages. MathJax loads from the internet, so the computer running the game needs
a connection.

An independent, non-commercial math review game for classroom use, not
affiliated with any television program.

## The pages

| Page | What it's for |
| --- | --- |
| `index.html` | The landing page: what the app is, how it works, how to write a game, and a FAQ |
| `guide.html` | The full guide to writing a game, for teachers |
| `host.html` | Set up and run a game (the teacher's screen) |
| `board.html` | The projector screen. The host page opens it; you don't open it yourself. |

## Running it on your own computer

The pages must be served over `http://`; opening the files directly won't
work. From this folder:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open <http://127.0.0.1:8000> in a current Chrome, Edge, Firefox or
Safari. The server is only reachable from this computer. (The game itself
runs in Safari 15.4 and later; loading a zipped game needs Safari 16.4,
Chrome or Edge 103, or Firefox 113.)

## Putting it online

Publish this folder with GitHub Pages (Settings → Pages → deploy from the
`main` branch), or any static host. Everything in `games/` is then public,
including the responses, so keep private games on your own computer and load
them with **Your own game** on the host page. Loaded files never leave the
browser.

## Running a game

1. Set your computer to **extend** its display onto the projector, not mirror
   it (on a Mac: System Settings → Displays; on Windows: Windows + P →
   Extend).
2. Open the host page and choose a game: one of the built-in games, or your
   own file dropped on **Your own game**.
3. Name the teams. There are three to start (Leonhard Euler, Emmy Noether
   and Srinivasa Ramanujan); rename them, remove them, or click **Add team**.
   A team can be a single player: just use the player's name. The app says
   "team" for whatever has a score; only the names you type appear on the
   board.
4. Choose what the board shows after a correct response: the response and
   the worked solution (the default; the solution only if the clue has one),
   just the response, or nothing.
5. Click **Open board window**, drag that window onto the projector, then
   click inside it (or press **F**) to go full screen. The top bar says
   **Board connected** when the two windows are talking.
6. Click **Start game**.

During the game:

- Click a value on your board to show that clue on the projector. If the clue
  is marked `write` or `say`, the board can show a **WRITE IT** or **SAY IT**
  banner. A setup option (also in the score panel during the game) picks
  which banners appear: **Write it only** (the default; players say every
  response unless the clue says to write it), both, **Say it only**, or none.
- Mark each team that responds **Correct** or **Incorrect**. The app adds or
  subtracts the value. A team can only be marked once per clue.
- **Show response screen** shows the response at any time, for example when nobody
  gets the clue. **Show the clue again** switches back.
- **Return to board** closes the clue. **Cancel: put this clue back** undoes
  opening a clue by mistake, before anyone is marked.
- To revisit a clue that's already been played, click its gray square. The
  board shows it marked "REVIEW", and no scoring happens.
- **Double Down** squares are marked "DD" on your screen only. When one is
  picked, the board shows DOUBLE DOWN; choose the team and enter the wager
  (up to the team's score or the board's top value, whichever is larger).
  **Peek at the clue and response** lets you read it first.
- The score panel shows each team's score, with **Adjust** to set one by hand,
  and lets you change what the board shows after a correct response.
- **Undo** reverses the last action. **End game** returns to the setup screen.
  The browser's **Back** button asks before leaving a game in progress; if
  you do leave, the scores are kept and **Resume saved game** picks up where you
  were.
- **Fermat's Last Round**: the board shows the category. Each team with a
  positive score secretly writes a wager (0 up to its score) and hands it to
  you; teams with no points sit the round out. Once you have every written
  wager, show the clue. You can type the wagers in before or while the teams
  work; if any are still blank, the app asks whether you've collected them
  before it shows the clue. Teams write their responses and hand them in when
  time is up; click **All responses collected** (every wager must be entered
  by then), and only then do the Correct and Incorrect buttons appear. Your
  screen lists the teams from the lowest score to the highest, the usual
  order for revealing responses, though you can mark them in any order. The
  first response marked correct puts the official response on the board
  (unless the after-a-correct-response setting is "Nothing"). Then click
  **Show final scores**.
  Your screen shows these steps during the round. While teams work, music
  plays in a small YouTube player on your screen (not the board), so the
  sound comes from your computer. To change the video or turn it off, edit
  `FINAL_MUSIC` in `js/config.js`.
- The game saves itself in the browser as you go. If the host page is closed
  or reloaded, it offers **Resume saved game**.

## Writing a game

A game is one LaTeX file. [`guide.html`](guide.html) walks teachers through
it; this section is the summary. The easiest start is **Download the
template** on the landing page or the guide, or the **Starter Game template**
link on the host page. It gives a `.zip` with `template.tex`,
`calculatedrisk.sty` and two example pictures in one folder, ready to edit in
any LaTeX editor or Overleaf. `template.tex` is the **Starter Game** on the
host page: a complete game in which each clue shows one feature, with a
comment saying which.

```latex
\documentclass{article}
\usepackage{calculatedrisk}              % options choose the PDF (see Printing)
\gametitle{Calculus I Review}
\newcommand{\dd}[1]{\frac{d}{d#1}}       % macros work inside math

\begin{document}

\begin{category}{Derivatives}
  \begin{clue}[say]
    It is the derivative of $x^3.$
  \response
    What is $3x^2$?
  \solution                              % optional worked solution
    By the power rule, $\dd{x} x^n = n x^{n-1}.$
  \end{clue}

  \begin{clue}[doubledown, write]
    ...
  \response
    ...
  \end{clue}
  % ... 5 clues per category
\end{category}

% ... as many categories as you like

\begin{final}{Series}
  It is the value of $\sum_{n=1}^\infty \frac{1}{n^2}.$
\response
  What is $\pi^2/6$?
\end{final}

\end{document}
```

- **Board size:** any number of categories, with 5 clues each. The board
  resizes to fit. Clues are worth 100–500 **by position**, so you can reorder
  them by moving blocks around.
- **Options on a clue**, combined with commas:
  - `doubledown` makes it a Double Down.
  - `write` or `say` tells players whether they must write their response
    before ringing in (a long expression) or can just say it ("What is 6?").
    A clue with neither shows no banner. By default only **WRITE IT**
    banners appear, so marking `say` is optional; see the banner setting.
- **Fermat's Last Round** comes after the categories. Every team writes its
  response, so it needs no `write` option. It's optional; the app reminds you
  if it's missing.
- **Solutions:** `\solution` is optional. Use it for worked steps (`align*`
  works well). It appears on your host screen and, depending on the setting,
  on the board's response screen.
- **Math** works in `$...$`, `\(...\)`, `\[...\]`, `$$...$$` and environments
  like `align*`. Your `\newcommand` and `\DeclareMathOperator` macros work
  inside math. Long equations shrink to fit the board.
- **Text** can use `\textbf`, `\emph`, `\textit`, `\texttt`, `\underline`,
  `\textcolor` with named colors, `itemize`, `enumerate`, `center`, `\\`,
  `\$`, quotes, dashes and accents. Anything else is reported when you load
  the file.
- **Pictures:** use `\includegraphics{rose.png}` anywhere in a clue, response
  or solution, and keep the image in the same folder as the game. On the
  board, the text goes on the left and the picture on the right. The
  `width=`/`height=` options only affect the PDF. Use PNG or JPG: both work in
  the game and in the PDF (browsers can't show PDF images, and pdflatex can't
  use SVG). A name without an extension (`rose`) finds `rose.png` or
  `rose.jpg`. To make a PNG from a TikZ drawing, compile it with
  `\documentclass[border=4pt]{standalone}` and convert it:
  `gs -dSAFER -dBATCH -dNOPAUSE -sDEVICE=pngalpha -r600 -o rose.png rose.pdf`
  (`gs` comes with MacTeX).
- **Your own macro package:** a game can `\usepackage{mymacros}`. Put
  `mymacros.sty` in the game's folder, and the app reads its macros too.
- MathJax doesn't support `@{...}` in array column specs. Use `align*`, or
  write `\begin{array}{rcl} u & = & x \end{array}` instead of
  `\begin{array}{r@{=}l} u & x \end{array}`.

**Loading it:** on the host page, drop the `.tex` file on **Your own game**
or click the tile to choose it. If the game has pictures (or its own `.sty`),
zip its folder first (in Finder, right-click → **Compress**; in Windows,
right-click → **Send to → Compressed (zipped) folder**) and load the `.zip`.
From Overleaf, use **Menu → Download → Source**. The app finds the game file
and pictures inside and ignores everything else, such as PDFs, TikZ sources
and `calculatedrisk.sty`. Selecting the `.tex` file and its pictures together
also works. The app lists any problems with line numbers, and **Preview the clues
and responses** shows everything rendered. Each clue there has a menu to
mark it ✍️ Write, 🗣️ Say or no mark for this game only; the `.tex` file isn't
changed, and loading the file again resets the marks. Games with pictures are saved
for **Resume** like any other; if the browser can't save a game (for
example, because its storage is turned off), the host page says so.

### Games without math: a plain text file

For a subject with no math, a game can be a plain `.txt` file instead, with
no LaTeX. The template is `games/text-template/text-template.txt` (the
**Starter Game (Plain Text)** on the host page, and the **plain text
template** download). Each part starts with a label at the start of a line:

```text
# Lines starting with # are notes.
Title: World History Review

Category: Ancient Rome
Clue: He was the first emperor of Rome.
Response: Who is Augustus?
Explanation: Optional, shown with the response like a worked solution.

Clue (double down, write): This structure is shown here.
Picture: colosseum.jpg
Response: What is the Colosseum?
# ... five clues per category, then more categories

Final: Famous Inventions
Clue: Alexander Graham Bell patented it in 1876.
Response: What is the telephone?
```

- A part runs until the next label. Text is shown exactly as typed (a `$`
  is just a dollar sign), and line breaks are kept; a blank line inside a
  part starts a new paragraph.
- Options go in parentheses after `Clue`: `double down`, `write`, `say`.
- `Picture:` adds a PNG or JPG to the clue, response or explanation it
  follows. Zip the folder to load a game with pictures, as with LaTeX games.
- Labels ignore case; `Answer:` and `Solution:` also work.
- The board and host call the explanation "Explanation" rather than
  "Solution". A plain text game makes no PDF.

`js/textparser.js` reads these files into the same game object as
`js/texparser.js`; the host picks the parser by the file's extension.

## Printing

Compile the game file with LaTeX as usual (pdflatex, xelatex or Overleaf).
`calculatedrisk.sty` must be in the same folder as the game (a downloaded game
already has it). By default the PDF shows an overview of the board, then the
clues, responses and worked solutions: the one to proofread while you write.
To change what it contains, add any of these options, separated by commas, as
in `\usepackage[clues, noboard]{calculatedrisk}`:

| Option | What it does |
| --- | --- |
| `clues` | Shows the clues only, e.g. a study sheet for students |
| `responses` | Shows the clues and responses |
| `solutions` | Shows the clues, responses and worked solutions (the default) |
| `writesay` | Shows each clue's `[write]` or `[say]` mark under its value. Handy while writing; leave it off for copies you give students. |
| `noboard` | Leaves out the board overview |

The web game ignores these options, and the PDFs never mention the Double
Down. Each clue stays on one page with its response; Fermat's Last Round
follows the last category on the same page when it fits, and a long worked
solution may continue onto the next page.

## Built-in games

The games on the host page live in `games/`, one folder each, and share one
master copy of `calculatedrisk.sty`:

```text
games/
  index.json                      the list shown on the host page
  calculatedrisk.sty              shared by every game
  build-figures.sh                rebuilds a game's pictures from its TikZ sources
  calculus1/
    calculus1.tex                 Sample Game: Single Variable Calculus
  multivariable-calculus/
    multivariable-calculus.tex    Sample Game: Multivariable Calculus
    ant-cube.png, ...             its pictures
    figures/                      TikZ sources for the pictures
  calculus2/
    calculus2.tex                 Sample Game: Limits and Integrals
  template/
    template.tex                  the Starter Game, also the downloadable template
    shaded-area.png, right-triangle.png
    figures/                      TikZ sources for the pictures
  text-template/
    text-template.txt             the Starter Game (Plain Text), also the plain text template
    japan-flag.png
```

To add one, put its folder in `games/` and add an entry to
[`games/index.json`](games/index.json) with the path (like
`my-game/my-game.tex`), a title and a one-line description. Keep the title
the same as the game's `\gametitle`. The entries appear on the host page in
the order they're listed. Built-in games load the shared style with
`\usepackage{../calculatedrisk}`; pdflatex warns that the package "provides
calculatedrisk", which is harmless. To rebuild a game's pictures after
editing a TikZ source, run `sh games/build-figures.sh games/GAME-FOLDER`
(it needs pdflatex and Ghostscript).

**Download** under each game gives a `.zip` of its folder: the `.tex` file,
the pictures it uses, and a copy of `calculatedrisk.sty`, with the line
changed to `\usepackage{calculatedrisk}` so the folder compiles on its own. To
turn a downloaded game back into a built-in one, put its folder in `games/`,
delete its `calculatedrisk.sty`, and change the line back to
`\usepackage{../calculatedrisk}`.

## Settings

`js/config.js` holds the settings you might want to change:

- `BOARD`: the number of clues in a category and what each row is worth.
  Set `enforceStandardSize` to `false` to allow categories of different
  lengths.
- `FINAL_MUSIC`: the YouTube video played on the host screen during
  Fermat's Last Round, and whether it starts on its own. Set
  `youtubeId: ''` to turn it off.
- `TEAMS`: the starting team names, how many teams you can add, and how
  long a name can be.
- `MATHJAX_MACROS`: screen versions of macros that MathJax can't run from
  their LaTeX definitions. One marked `always: true` is there even if the
  game never defines it.
- `GAME_NAME` and `FINAL_NAME`: what the app calls itself and the final
  round. The HTML pages, the guide and `calculatedrisk.sty` have their own
  copies, so a rename means changing those too.
- `APP_ID`: the prefix on everything the app keeps in the browser. Change it
  and the app forgets saved games and preferences.

To upgrade MathJax, edit `js/mathjax-config.js`. It holds the version and
the file's integrity hash, which have to change together; the comment at the
top shows how to get the new hash.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `guide.html`, `css/landing.css`, `js/landing.js` | Landing page and the guide to writing a game |
| `host.html`, `css/host.css`, `js/host.js` | Host window: setup, loading files, saving, and drawing the game screens |
| `js/game.js` | The rules: game state, scoring, Double Down, Fermat's Last Round, undo, and what the board may see |
| `board.html`, `css/board.css`, `js/board.js` | Projector window: display only |
| `css/shared.css` | Colors and clue styles used by both windows |
| `js/texparser.js` | Reads `.tex` game files and reports problems |
| `js/textparser.js` | Reads plain text (`.txt`) game files and reports problems |
| `js/files.js`, `js/zip.js` | Finding a game's pictures; reading and writing `.zip` files |
| `js/config.js` | Settings (see above) |
| `js/sync.js` | Connects the two windows (BroadcastChannel) |
| `js/storage.js` | Keeps a running game in IndexedDB so it can be resumed |
| `js/math.js`, `js/mathjax-config.js` | Loading and setting up MathJax, typesetting, and fitting wide equations |
| `js/util.js` | Small shared helpers: escaping text, formatting scores, ranking teams, picture types |
| `img/favicon.svg` | Site icon |
| `games/` | Built-in games, the shared `calculatedrisk.sty`, the template, and the figure script |
| `test/`, `package.json` | Automated tests (see below) |

## Tests

The tests check the game-file parser, the rules of play (scoring, wagers,
undo, and that the board never shows a response before it's revealed), the
built-in games (each must load cleanly, with all its pictures present), and
the zip and helper code. They need Node.js 22 or newer and nothing else:

```sh
npm test
```

Run them after changing anything in `js/` or `games/`.

## License

[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). You may share and adapt this work for non-commercial purposes, with attribution. See [LICENSE](LICENSE).
