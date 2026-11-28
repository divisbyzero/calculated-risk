#!/bin/sh
# Rebuild a game's PNG figures from the TikZ sources in its figures/ folder
# (needs pdflatex and Ghostscript, as in MacTeX). Each figures/NAME.tex
# becomes NAME.png in the game's folder. Run from anywhere:
#   sh games/build-figures.sh games/template
#   sh games/build-figures.sh games/multivariable-calculus
if [ $# -ne 1 ]; then
  echo "usage: sh $0 GAME-FOLDER" >&2
  exit 2
fi
cd "$1/figures" || exit 1
for f in *.tex; do
  [ -e "$f" ] || { echo "no .tex files in $1/figures" >&2; exit 1; }
  n="${f%.tex}"
  pdflatex -interaction=nonstopmode -halt-on-error "$f" >/dev/null || { echo "LaTeX failed: $f"; exit 1; }
  gs -q -dSAFER -dBATCH -dNOPAUSE -sDEVICE=pngalpha -r600 -dTextAlphaBits=4 -dGraphicsAlphaBits=4 -o "../$n.png" "$n.pdf"
  rm -f "$n.aux" "$n.log" "$n.pdf"
  echo "made $n.png"
done
