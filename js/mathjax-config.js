// MathJax settings shared by every page that shows math, and the one place
// that loads MathJax itself. Each page loads this file (a plain script, not
// a module) in its <head>.
//
// To upgrade MathJax, change MATHJAX_URL and MATHJAX_INTEGRITY together.
// The integrity value is the file's SHA-384 hash; the browser refuses the
// file if it doesn't match, so a tampered copy on the CDN can't run. To
// compute it:
//   curl -s URL | openssl dgst -sha384 -binary | openssl base64 -A
// and put "sha384-" in front.
var MATHJAX_URL = 'https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-chtml.js';
var MATHJAX_INTEGRITY = 'sha384-AHAnt9ZhGeHIrydA1Kp1L7FN+2UosbF7RQg6C+9Is/a7kDpQ1684C2iH2VWil6r4';

window.MathJax = {
  tex: {
    inlineMath: [['$', '$'], ['\\(', '\\)']],
    displayMath: [['$$', '$$'], ['\\[', '\\]']],
    processEscapes: true, // \$ shows a literal dollar sign
    processEnvironments: true, // align*, equation, ... outside $...$
  },
  options: {
    enableMenu: false,
  },
  startup: {
    typeset: false, // the app typesets content as it is shown
  },
};

(function () {
  var s = document.createElement('script');
  s.src = MATHJAX_URL;
  s.integrity = MATHJAX_INTEGRITY;
  s.crossOrigin = 'anonymous';
  s.async = true;
  document.head.appendChild(s);
})();
