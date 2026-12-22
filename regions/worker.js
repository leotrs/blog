// Generates puzzles off the main thread so the board never stutters.
importScripts('core.js');
onmessage = e => {
  const { kind, n } = e.data;
  try { postMessage({ kind, n, P: self.Deduce.generate(kind, n) }); }
  catch (err) { postMessage({ kind, n, err: String(err) }); }
};
