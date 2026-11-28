// The landing page: typeset the sample clue, and download the template.

import { setUpTemplateButtons } from './files.js';
import { whenMathLoaded, typeset } from './math.js';

setUpTemplateButtons();

// MathJax is told not to typeset the whole page (the code sample has $...$
// in it), so typeset just the sample clue once MathJax is ready. Without
// MathJax the sample just shows its LaTeX.
whenMathLoaded().then((ok) => {
  if (ok) for (const el of document.querySelectorAll('.mock-clue-text')) typeset(el);
});
