// Runs inside Rhino (JavaScript 1.7/1.8), in the grader's sandbox. It receives
// only the inputs, never the expected outputs: Node compares the results.
// Everything lives inside a function because solutions use globals such as `i`.
//
// stdout: __PHB_START__, then per case `__PHB_CASE__ <position>` and one line
// with JSON.stringify(g(...input)) or __PHB_EXC__, then __PHB_END__.
// stderr gets the same case markers, so Node can restore the original order.
(function () {
  var out = java.lang.System.out;
  var err = java.lang.System.err;
  var stringify = JSON.stringify;
  var load_ = load;
  var inputs = JSON.parse(String(readFile('inputs.json', 'UTF-8')));
  var cx = org.mozilla.javascript.Context.getCurrentContext();
  if (cx.getOptimizationLevel() < 0) cx.setMaximumInterpreterStackDepth(4096);
  var line = function (stream, text) { stream.println(text); stream.flush(); };

  // Printed before the solution runs: without it, the bench failed, not the solution.
  line(out, '__PHB_START__');
  try {
    load_('solution.js');
  } catch (e) {
    line(out, '__PHB_EXC__');
    return;
  }
  if (typeof g !== 'function') {
    line(out, '__PHB_NOG__');
    return;
  }
  var fn = g;
  for (var p = 0; p < inputs.length; p++) {
    line(err, '__PHB_CASE__ ' + p);
    line(out, '__PHB_CASE__ ' + p);
    var result;
    try {
      result = String(stringify(fn.apply(null, inputs[p])));
    } catch (e) {
      result = '__PHB_EXC__';
    }
    line(out, result);
  }
  line(err, '__PHB_END__');
  line(out, '__PHB_END__');
})();
