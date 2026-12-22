// Deduce — puzzle generation and logic solvers (no DOM).
// Every puzzle is accepted only if a deduction-only solver finishes it,
// so each has exactly one solution and never needs a guess.
(function (root) {
  'use strict';

  // ---------- seeded randomness ----------
  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function RNG(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }

  // ---------- runs ----------
  function runs(bits) {
    const out = []; let c = 0;
    for (const b of bits) { if (b) c++; else if (c) { out.push(c); c = 0; } }
    if (c) out.push(c);
    return out.length ? out : [0];
  }
  // Cyclic runs, ordered by where each run starts; index 0 is the first cell
  // clockwise after the top, so a run wrapping over the top is listed last.
  function cycRuns(bits) {
    const L = bits.length;
    if (bits.every(b => b)) return [L];
    if (!bits.some(b => b)) return [0];
    const lin = runs(bits);
    if (bits[0] && bits[L - 1] && lin.length > 1) {
      const first = lin.shift();
      lin[lin.length - 1] += first;
    }
    return lin;
  }
  const maskCache = new Map();
  function masksFor(L, clue, cyclic) {
    const key = L + '|' + (cyclic ? 1 : 0) + '|' + clue.join(',');
    let m = maskCache.get(key);
    if (m) return m;
    m = [];
    const want = clue.join(',');
    const bits = new Array(L);
    for (let x = 0; x < (1 << L); x++) {
      for (let j = 0; j < L; j++) bits[j] = (x >> j) & 1;
      const r = cyclic ? cycRuns(bits) : runs(bits);
      if (r.join(',') === want) m.push(x);
    }
    maskCache.set(key, m);
    return m;
  }
  // ---------- coloured line solver (Threads) ----------
  // Bead values: 0 empty, 1 coral, 2 blue. A clue is a list of [length, colour]
  // runs; runs of the same colour need a gap, different colours may touch.
  function colourRuns(vals) {
    const out = []; let c = 0, n = 0;
    for (const v of vals) {
      if (v === c && v) n++;
      else { if (c && n) out.push([n, c]); c = v; n = v ? 1 : 0; }
    }
    if (c && n) out.push([n, c]);
    return out.length ? out : [[0, 0]];
  }
  function lineClue(line, vals) {
    return colourRuns(line.cells.map(c => (vals[c] === 1 || vals[c] === 2) ? vals[c] : 0));
  }
  const clueKey = clue => clue.map(r => r[0] + ':' + r[1]).join(',');
  const candCache = new Map();
  function candsFor(L, clue) {
    const key = L + '|' + clueKey(clue);
    let out = candCache.get(key);
    if (out) return out;
    out = [];
    if (clue[0][0] === 0) { out.push(new Array(L).fill(0)); candCache.set(key, out); return out; }
    const k = clue.length, restMin = new Array(k + 1).fill(0);
    for (let i = k - 1; i >= 0; i--) restMin[i] = restMin[i + 1] + clue[i][0] + (i + 1 < k && clue[i + 1][1] === clue[i][1] ? 1 : 0);
    const arr = new Array(L).fill(0);
    const rec = (i, pos) => {
      if (i === k) { out.push(arr.slice()); return; }
      const [n, col] = clue[i];
      const start = i > 0 && clue[i - 1][1] === col ? pos + 1 : pos;
      for (let s = start; s + restMin[i] <= L; s++) {
        for (let j = s; j < s + n; j++) arr[j] = col;
        rec(i + 1, s + n);
        for (let j = s; j < s + n; j++) arr[j] = 0;
      }
    };
    rec(0, 0);
    candCache.set(key, out);
    return out;
  }
  // known[c]: -1 unknown, else the bead's value
  function lineStep(P, known, li) {
    const line = P.lines[li], cells = line.cells, cands = line.cands, L = cells.length;
    const poss = new Array(L).fill(0);
    let any = false;
    outer: for (const cand of cands) {
      for (let j = 0; j < L; j++) { const k = known[cells[j]]; if (k >= 0 && k !== cand[j]) continue outer; }
      any = true;
      for (let j = 0; j < L; j++) poss[j] |= 1 << cand[j];
    }
    if (!any) return null;
    const out = [];
    for (let j = 0; j < L; j++) {
      if (known[cells[j]] >= 0) continue;
      const p = poss[j];
      if (p === 1) out.push([cells[j], 0]); else if (p === 2) out.push([cells[j], 1]); else if (p === 4) out.push([cells[j], 2]);
    }
    return out;
  }
  function solveLines(P, known) {
    let changed = true;
    while (changed) {
      changed = false;
      for (let li = 0; li < P.lines.length; li++) {
        const r = lineStep(P, known, li);
        if (r === null) return false;
        for (const [c, v] of r) { known[c] = v; changed = true; }
      }
    }
    return known.every(v => v >= 0);
  }
  function hintLines(P, known) {
    for (let li = 0; li < P.lines.length; li++) {
      const r = lineStep(P, known, li);
      if (r && r.length) return { via: [li], cells: r };
    }
    return null;
  }

  // ---------- Curveball helpers ----------
  // Which boards are curveballs: every 4th board, rotating through variants.
  // Compact and coastline twists were tried and dropped: added constraints made
  // boards easier. Two colours is the one that takes information away.
  const VARIANTS = ['colours', 'colours3'];
  function variantFor(n) { return n % 4 === 0 ? VARIANTS[(n / 4 - 1) % VARIANTS.length] : null; }
  // cells within P.radius steps of cell c (compact islands)
  function ballOf(P, c) {
    P._b = P._b || {};
    if (P._b[c]) return P._b[c];
    const dist = new Map([[c, 0]]), q = [c];
    for (let h = 0; h < q.length; h++) {
      const x = q[h]; if (dist.get(x) >= P.radius) continue;
      for (const d of P.adj[x]) if (!dist.has(d)) { dist.set(d, dist.get(x) + 1); q.push(d); }
    }
    return (P._b[c] = new Set(dist.keys()));
  }

  // ---------- Two-colour island solver ----------
  // Each cell keeps the set of states still possible: 1 sea, 2 coral, 4 blue.
  // Islands are connected cells of one colour; each holds exactly one number of
  // its colour equal to its size. Different colours may touch, same may not.
  // Sea connects, and every sea cell touches land of either colour.
  const single = d => d === 1 || d === 2 || d === 4 || d === 8;
  // colours in play (1..ncol) and the bit mask of all land states
  const KS = P => (P.ncol === 3 ? [1, 2, 3] : [1, 2]);
  const LAND = P => (P.ncol === 3 ? 14 : 6);
  const isLand = d => d === 2 || d === 4 || d === 8;
  function colourComps(P, dom, k) {
    const b = 1 << k, N = P.N, comp = new Int32Array(N).fill(-1), comps = [];
    for (let s = 0; s < N; s++) {
      if (dom[s] !== b || comp[s] >= 0) continue;
      const id = comps.length, cells = [s], clues = [];
      comp[s] = id;
      for (let h = 0; h < cells.length; h++) {
        const c = cells[h];
        if (P.num[c] && P.col[c] === k) clues.push(c);
        for (const d of P.adj[c]) if (dom[d] === b && comp[d] < 0) { comp[d] = id; cells.push(d); }
      }
      comps.push({ cells, clues, size: cells.length, v: clues.length === 1 ? P.num[clues[0]] : 0 });
    }
    return { comp, comps };
  }
  function colourStep(P, dom) {
    const N = P.N, adj = P.adj;
    if (dom.some(d => d === 0)) return null;
    const C = [null, ...KS(P).map(k => colourComps(P, dom, k))];
    for (const k of KS(P)) for (const K of C[k].comps) {
      if (K.clues.length > 1 || (K.clues.length === 1 && K.size > K.v)) return null;
    }
    for (let c = 0; c < N; c++) if (dom[c] === 1 && adj[c].every(d => dom[d] === 1)) return null;
    const joinBad = (x, k) => {
      const b = 1 << k, { comp, comps } = C[k], ids = new Set();
      for (const d of adj[x]) if (dom[d] === b) ids.add(comp[d]);
      let size = 1, clues = 0, v = 0;
      for (const id of ids) { size += comps[id].size; clues += comps[id].clues.length; if (comps[id].clues.length) v = comps[id].v; }
      return clues > 1 || (clues === 1 && size > v);
    };
    // complete islands: neighbours can't be that colour
    for (const k of KS(P)) {
      const b = 1 << k;
      for (const K of C[k].comps) {
        if (K.clues.length !== 1 || K.size !== K.v) continue;
        const out = new Map();
        for (const c of K.cells) for (const d of adj[c]) if ((dom[d] & b) && dom[d] !== b) out.set(d, dom[d] & ~b);
        if (out.size) return { rule: 'complete', cells: [...out], via: K.clues };
      }
    }
    // a cell that would merge two numbers, or overgrow, can't take that colour
    for (let x = 0; x < N; x++) {
      if (single(dom[x])) continue;
      for (const k of KS(P)) if ((dom[x] & (1 << k)) && joinBad(x, k)) return { rule: 'separate', cells: [[x, dom[x] & ~(1 << k)]], via: [] };
    }
    // coast: a sea cell with only one possible land neighbour
    for (let c = 0; c < N; c++) {
      if (dom[c] !== 1 || adj[c].some(d => isLand(dom[d]))) continue;
      const cand = adj[c].filter(d => dom[d] & LAND(P));
      if (!cand.length) return null;
      if (cand.length === 1 && (dom[cand[0]] & 1)) return { rule: 'coast', cells: [[cand[0], dom[cand[0]] & LAND(P)]], via: [c] };
    }
    for (let x = 0; x < N; x++) {
      if ((dom[x] & 1) && dom[x] !== 1 && adj[x].every(d => dom[d] === 1)) return { rule: 'inland', cells: [[x, dom[x] & LAND(P)]], via: [] };
    }
    // growth: an island with one way to grow; corners when one cell is left
    for (const k of KS(P)) {
      const b = 1 << k;
      for (const K of C[k].comps) {
        const need = K.clues.length ? K.v - K.size : 1;
        if (need <= 0) continue;
        const opts = new Set();
        for (const c of K.cells) for (const d of adj[c]) if ((dom[d] & b) && dom[d] !== b && !joinBad(d, k)) opts.add(d);
        if (!opts.size) return null;
        const via = K.clues.length ? K.clues : [K.cells[0]];
        if (opts.size === 1) return { rule: 'grow', cells: [[[...opts][0], b]], via };
        if (K.clues.length && need === 1) {
          const o = [...opts], out = [];
          for (let x = 0; x < N; x++) {
            if (!(dom[x] & b) || dom[x] === b || opts.has(x)) continue;
            if (o.every(a => adj[a].includes(x)) && !K.cells.some(c => adj[c].includes(x))) out.push([x, dom[x] & ~b]);
          }
          if (out.length) return { rule: 'corner', cells: out, via };
        }
      }
    }
    // reach: a colour no matching number can reach is ruled out
    for (const k of KS(P)) {
      const b = 1 << k, { comp, comps } = C[k], reach = new Uint8Array(N);
      for (const K of comps) {
        if (K.clues.length !== 1) continue;
        const kid = comp[K.cells[0]], left = K.v - K.size;
        const other = e => dom[e] === b && comp[e] !== kid && comps[comp[e]].clues.length;
        const dist = new Int32Array(N).fill(-1), q = [];
        for (const c of K.cells) { dist[c] = 0; q.push(c); }
        for (let h = 0; h < q.length; h++) {
          const c = q[h]; if (dist[c] >= left) continue;
          for (const d of adj[c]) {
            if (dist[d] >= 0 || !(dom[d] & b) || other(d) || adj[d].some(other)) continue;
            dist[d] = dist[c] + 1; reach[d] = 1; q.push(d);
          }
        }
      }
      const out = [];
      for (let x = 0; x < N; x++) if ((dom[x] & b) && dom[x] !== b && !reach[x]) out.push([x, dom[x] & ~b]);
      if (out.length) return { rule: 'unreachable', cells: out, via: [] };
      for (let x = 0; x < N; x++) if (dom[x] === b && !comps[comp[x]].clues.length && !reach[x]) return null;
    }
    // sea pockets with one way out
    {
      const sc = new Int32Array(N).fill(-1), seas = [];
      for (let s = 0; s < N; s++) {
        if (dom[s] !== 1 || sc[s] >= 0) continue;
        const id = seas.length, cells = [s]; sc[s] = id;
        for (let h = 0; h < cells.length; h++) for (const d of adj[cells[h]]) if (dom[d] === 1 && sc[d] < 0) { sc[d] = id; cells.push(d); }
        seas.push(cells);
      }
      if (seas.length > 1) for (const S of seas) {
        const exits = new Set();
        for (const c of S) for (const d of adj[c]) if ((dom[d] & 1) && dom[d] !== 1) exits.add(d);
        if (!exits.size) return null;
        if (exits.size === 1) return { rule: 'sea', cells: [[[...exits][0], 1]], via: [S[0]] };
      }
    }
    // the only link between parts of the sea is sea
    {
      const seaCells = []; for (let c = 0; c < N; c++) if (dom[c] === 1) seaCells.push(c);
      if (seaCells.length > 1) for (let x = 0; x < N; x++) {
        if (!(dom[x] & 1) || dom[x] === 1) continue;
        const seen = new Uint8Array(N); seen[x] = 1;
        const q = [seaCells[0]]; seen[seaCells[0]] = 1;
        for (let h = 0; h < q.length; h++) for (const d of adj[q[h]]) if (!seen[d] && (dom[d] & 1)) { seen[d] = 1; q.push(d); }
        if (seaCells.some(s => !seen[s])) return { rule: 'link', cells: [[x, 1]], via: [] };
      }
    }
    // choke points on the way to an island's full size
    for (const k of KS(P)) {
      const b = 1 << k, { comp, comps } = C[k];
      for (const K of comps) {
        if (K.clues.length !== 1) continue;
        const left = K.v - K.size; if (left <= 0) continue;
        const kid = comp[K.cells[0]];
        const other = e => dom[e] === b && comp[e] !== kid && comps[comp[e]].clues.length;
        const allowed = d => (dom[d] & b) && !other(d) && !adj[d].some(other);
        const count = skip => {
          const dist = new Int32Array(N).fill(-1), q = []; let got = 0;
          for (const c of K.cells) { dist[c] = 0; q.push(c); }
          for (let h = 0; h < q.length; h++) {
            const c = q[h]; if (dist[c] >= left) continue;
            for (const d of adj[c]) if (dist[d] < 0 && d !== skip && allowed(d) && dom[d] !== b) { dist[d] = dist[c] + 1; q.push(d); got++; }
          }
          return got;
        };
        if (count(-1) < left) return null;
        const ring = new Set();
        for (const c of K.cells) for (const d of adj[c]) if (allowed(d) && dom[d] !== b) { ring.add(d); for (const e of adj[d]) if (allowed(e) && dom[e] !== b) ring.add(e); }
        for (const x of ring) if (count(x) < left) return { rule: 'choke', cells: [[x, b]], via: K.clues };
      }
    }
    return { rule: 'none', cells: [], via: [] };
  }
  function checkColour(P, vals) {
    const v = vals.map(x => (x >= 1 && x <= (P.ncol || 2) ? x : 0)), N = P.N;
    for (let c = 0; c < N; c++) if (P.num[c] && v[c] !== P.col[c]) return false;
    for (const k of KS(P)) {
      const dom = v.map(x => (x === k ? 1 << k : 1));
      for (const K of colourComps(P, dom, k).comps) if (K.clues.length !== 1 || K.size !== K.v) return false;
    }
    for (let c = 0; c < N; c++) if (!v[c] && P.adj[c].every(d => !v[d])) return false;
    const first = v.indexOf(0);
    if (first < 0) return true;
    const seen = new Uint8Array(N), q = [first]; seen[first] = 1;
    for (let h = 0; h < q.length; h++) for (const d of P.adj[q[h]]) if (!v[d] && !seen[d]) { seen[d] = 1; q.push(d); }
    return q.length === v.filter(x => !x).length;
  }
  function solveColour(P, dom) {
    for (let guard = 0; guard < 6 * P.N + 20; guard++) {
      const r = colourStep(P, dom);
      if (r === null) return false;
      if (!r.cells.length) break;
      for (const [c, d] of r.cells) dom[c] = d;
    }
    if (!dom.every(single)) return false;
    return checkColour(P, dom.map(d => (d === 2 ? 1 : d === 4 ? 2 : d === 8 ? 3 : 0)));
  }
  // what a player state (0 open, 1 coral, 2 blue, 3 sea) still allows per cell
  function colourDomains(P, cells) {
    const nc = P.ncol || 2;
    return cells.map(v => (v === 0 ? 1 | LAND(P) : v === nc + 1 ? 1 : 1 << v));
  }

  // ---------- Island solver (Regions) ----------
  // Rules: every island (connected filled cells) holds exactly one number,
  // equal to its size; islands never touch; the sea (all other cells) is
  // connected; every sea cell touches at least one island (the coast rule).
  // known[c]: -1 unknown, 0 sea, 1 island.
  function islandComps(P, known) {
    const N = P.N, comp = new Int32Array(N).fill(-1), comps = [];
    for (let s = 0; s < N; s++) {
      if (known[s] !== 1 || comp[s] >= 0) continue;
      const id = comps.length, cells = [s], clues = [];
      comp[s] = id;
      for (let h = 0; h < cells.length; h++) {
        const c = cells[h];
        if (P.num[c]) clues.push(c);
        for (const d of P.adj[c]) if (known[d] === 1 && comp[d] < 0) { comp[d] = id; cells.push(d); }
      }
      comps.push({ cells, clues, size: cells.length, v: clues.length === 1 ? (P.coastOnly ? Infinity : P.num[clues[0]]) : 0 });
    }
    return { comp, comps };
  }
  // Facts about joining unknown cell c to the islands around it.
  function joinInfo(P, known, comp, comps, c) {
    const ids = new Set();
    for (const d of P.adj[c]) if (known[d] === 1) ids.add(comp[d]);
    let size = 1, clued = [];
    for (const id of ids) { size += comps[id].size; if (comps[id].clues.length) clued.push(id); }
    const nClues = clued.reduce((a, id) => a + comps[id].clues.length, 0);
    let bad = nClues > 1 || (nClues === 1 && size > comps[clued[0]].v);
    // compact islands: every cell within reach of its number
    if (!bad && P.radius && nClues === 1 && !ballOf(P, comps[clued[0]].clues[0]).has(c)) bad = true;
    return { ids, size, clued, bad };
  }
  function islandStep(P, known) {
    const N = P.N, adj = P.adj;
    const { comp, comps } = islandComps(P, known);
    // contradictions
    for (const K of comps) {
      if (K.clues.length > 1) return null;
      if (K.clues.length === 1 && K.size > K.v) return null;
      if (K.clues.length === 1 && P.radius) { const B = ballOf(P, K.clues[0]); if (K.cells.some(x => !B.has(x))) return null; }
      if (K.clues.length === 1 && P.coast) {
        // coastline: known sea around the island can't exceed its coast count
        const nb = new Set(); let open = 0;
        for (const x of K.cells) for (const d of adj[x]) if (known[d] !== 1) { if (known[d] === 0) nb.add(d); else open++; }
        const want = P.coast[K.clues[0]];
        if (nb.size > want) return null;
        if (!open && nb.size !== want) return null;
      }
    }
    for (let c = 0; c < N; c++) if (known[c] === 0 && adj[c].every(d => known[d] === 0)) return null;
    // R0: numbered cells are island
    for (let c = 0; c < N; c++) if (P.num[c] && known[c] < 0) return { rule: 'number', cells: [[c, 1]], via: [c] };
    // R1: a complete island is surrounded by sea
    for (const K of comps) {
      if (K.clues.length !== 1 || K.size !== K.v) continue;
      const out = [];
      for (const c of K.cells) for (const d of adj[c]) if (known[d] < 0 && !out.some(o => o[0] === d)) out.push([d, 0]);
      if (out.length) return { rule: 'complete', cells: out, via: K.clues };
    }
    // R2: a cell that would join two numbers, or overgrow an island, is sea
    for (let c = 0; c < N; c++) {
      if (known[c] >= 0) continue;
      const j = joinInfo(P, known, comp, comps, c);
      if (j.bad) return { rule: 'separate', cells: [[c, 0]], via: j.clued.flatMap(id => comps[id].clues) };
    }
    // coast-only boards: reason from each island's coastline count
    if (P.coastOnly) for (const K of comps) {
      if (K.clues.length !== 1) continue;
      const sea = new Set(), open = new Set();
      for (const x of K.cells) for (const d of adj[x]) { if (known[d] === 0) sea.add(d); else if (known[d] < 0) open.add(d); }
      const want = P.coast[K.clues[0]];
      if (!open.size) continue;
      // coast already complete: any more sea would lengthen it, so open neighbours are land
      if (sea.size === want) {
        for (const x of open) if (joinInfo(P, known, comp, comps, x).bad) return null;
        return { rule: 'coastfull', cells: [...open].map(x => [x, 1]), via: K.clues };
      }
      // one open neighbour, but the coast still needs more than one more cell: it must be land
      if (open.size === 1 && sea.size + 1 < want) return { rule: 'coastshort', cells: [[[...open][0], 1]], via: K.clues };
    }
    // R6 (coast): a sea cell needs an island neighbour; if only one
    // neighbour is still open, it must be island
    for (let c = 0; c < N; c++) {
      if (known[c] !== 0 || adj[c].some(d => known[d] === 1)) continue;
      const u = adj[c].filter(d => known[d] < 0);
      if (u.length === 1) return { rule: 'coast', cells: [[u[0], 1]], via: [c] };
    }
    // an open cell whose neighbours are all sea can't be sea itself
    for (let c = 0; c < N; c++) {
      if (known[c] < 0 && adj[c].every(d => known[d] === 0)) return { rule: 'inland', cells: [[c, 1]], via: [] };
    }
    // R4: an island with a single way to grow takes it
    for (const K of comps) {
      if (P.coastOnly && K.clues.length) continue;
      const need = K.clues.length ? K.v - K.size : 1;
      if (need <= 0) continue;
      const opts = new Set();
      for (const c of K.cells) for (const d of adj[c]) if (known[d] < 0 && !joinInfo(P, known, comp, comps, d).bad) opts.add(d);
      if (opts.size === 0) return null;
      if (opts.size === 1) return { rule: 'grow', cells: [[[...opts][0], 1]], via: K.clues.length ? K.clues : [K.cells[0]] };
      // R7: one cell left to add — cells touching every option end up next to the finished island
      if (K.clues.length && need === 1) {
        const o = [...opts], out = [];
        for (let x = 0; x < N; x++) {
          if (known[x] >= 0 || opts.has(x)) continue;
          if (o.every(a => adj[a].includes(x)) && !K.cells.some(c => adj[c].includes(x))) out.push([x, 0]);
        }
        if (out.length) return { rule: 'corner', cells: out, via: K.clues };
      }
    }
    // R3: cells no number can reach are sea
    {
      const reach = new Uint8Array(N);
      for (const K of comps) {
        if (K.clues.length !== 1) continue;
        const left = K.v - K.size;
        const dist = new Int32Array(N).fill(-1), q = [];
        for (const c of K.cells) { dist[c] = 0; q.push(c); }
        for (let h = 0; h < q.length; h++) {
          const c = q[h];
          if (dist[c] >= left) continue;
          for (const d of adj[c]) {
            if (dist[d] >= 0 || known[d] === 0) continue;
            if (P.radius && !ballOf(P, K.clues[0]).has(d)) continue;
            if (known[d] === 1 && comp[d] !== comp[K.cells[0]] && comps[comp[d]].clues.length) continue;
            // must not touch a different numbered island
            if (adj[d].some(e => known[e] === 1 && comp[e] !== comp[K.cells[0]] && comps[comp[e]].clues.length)) continue;
            dist[d] = dist[c] + 1; reach[d] = 1; q.push(d);
          }
        }
      }
      const out = [];
      for (let c = 0; c < N; c++) if (known[c] < 0 && !reach[c]) out.push([c, 0]);
      if (out.length) return { rule: 'unreachable', cells: out, via: [] };
      for (let c = 0; c < N; c++) if (known[c] === 1 && comps[comp[c]].clues.length === 0 && !reach[c]) return null;
    }
    // R5: a pocket of sea with a single way out must take it
    {
      const sc = new Int32Array(N).fill(-1), seas = [];
      let total = 0;
      for (let s = 0; s < N; s++) {
        if (known[s] !== 0 || sc[s] >= 0) continue;
        const id = seas.length, cells = [s]; sc[s] = id;
        for (let h = 0; h < cells.length; h++) for (const d of adj[cells[h]]) if (known[d] === 0 && sc[d] < 0) { sc[d] = id; cells.push(d); }
        seas.push(cells); total += cells.length;
      }
      if (seas.length > 1) {
        for (const S of seas) {
          const exits = new Set();
          for (const c of S) for (const d of adj[c]) if (known[d] < 0) exits.add(d);
          if (exits.size === 0) return null;
          if (exits.size === 1) return { rule: 'sea', cells: [[[...exits][0], 0]], via: [S[0]] };
        }
      }
    }
    // R8: a cell that is the only link between parts of the sea must be sea
    // (articulation points of the non-island graph that separate sea cells)
    {
      let seaTotal = 0, root = -1;
      for (let c = 0; c < N; c++) if (known[c] === 0) { seaTotal++; if (root < 0) root = c; }
      if (seaTotal > 1) {
        const disc = new Int32Array(N).fill(-1), low = new Int32Array(N), sub = new Int32Array(N);
        let t = 0, found = -1;
        // iterative DFS
        const stack = [[root, -1, 0]];
        disc[root] = low[root] = t++; sub[root] = 1;
        while (stack.length && found < 0) {
          const top = stack[stack.length - 1], [u, parent] = top;
          if (top[2] < adj[u].length) {
            const v = adj[u][top[2]++];
            if (known[v] === 1 || v === parent) continue;
            if (disc[v] < 0) { disc[v] = low[v] = t++; sub[v] = known[v] === 0 ? 1 : 0; stack.push([v, u, 0]); }
            else low[u] = Math.min(low[u], disc[v]);
          } else {
            stack.pop();
            if (parent >= 0) {
              low[parent] = Math.min(low[parent], low[u]);
              sub[parent] += sub[u];
              // u's subtree hangs off parent alone: parent separates it from the rest
              if (known[parent] < 0 && low[u] >= disc[parent] && sub[u] > 0 && seaTotal - sub[u] > 0) found = parent;
            }
          }
        }
        let reached = 0; for (let c = 0; c < N; c++) if (known[c] === 0 && disc[c] >= 0) reached++;
        if (found < 0 && reached < seaTotal) return null;
        if (found >= 0) return { rule: 'link', cells: [[found, 0]], via: [] };
      }
    }
    // R9: if every way for an island to reach its size passes through a cell, it is island
    for (const K of comps) {
      if (K.clues.length !== 1 || P.coastOnly) continue;
      const left = K.v - K.size;
      if (left <= 0) continue;
      const kid = comp[K.cells[0]];
      const allowed = d => known[d] !== 0 && !(known[d] === 1 && comp[d] !== kid) && (!P.radius || ballOf(P, K.clues[0]).has(d)) &&
        !adj[d].some(e => known[e] === 1 && comp[e] !== kid && comps[comp[e]].clues.length);
      const count = skip => {
        const dist = new Int32Array(N).fill(-1), q = [];
        for (const c of K.cells) { dist[c] = 0; q.push(c); }
        let got = 0;
        for (let h = 0; h < q.length; h++) {
          const c = q[h];
          if (dist[c] >= left) continue;
          for (const d of adj[c]) {
            if (dist[d] >= 0 || d === skip || !allowed(d)) continue;
            dist[d] = dist[c] + 1; q.push(d); got++;
          }
        }
        return got;
      };
      if (count(-1) < left) return null;
      const cand = new Set();
      for (const c of K.cells) for (const d of adj[c]) if (known[d] < 0 && allowed(d)) cand.add(d);
      // only cells near the island can be choke points; check the frontier and one ring out
      const ring = new Set(cand);
      for (const d of cand) for (const e of adj[d]) if (known[e] < 0 && allowed(e)) ring.add(e);
      for (const x of ring) if (count(x) < left) return { rule: 'choke', cells: [[x, 1]], via: K.clues };
    }
    return { rule: 'none', cells: [], via: [] };
  }
  function solveRegions(P, known) {
    for (let guard = 0; guard < 4 * P.N + 20; guard++) {
      const r = islandStep(P, known);
      if (r === null) return false;
      if (!r.cells.length) break;
      for (const [c, v] of r.cells) known[c] = v;
    }
    if (!known.every(v => v >= 0)) return false;
    return checkIslands(P, known);
  }
  // full rule check of a finished assignment (1 island, anything else sea)
  function checkIslands(P, vals) {
    const known = vals.map(v => (v === 1 ? 1 : 0));
    const { comps } = islandComps(P, known);
    for (const K of comps) {
      if (K.clues.length !== 1 || (!P.coastOnly && K.size !== K.v)) return false;
      if (P.radius) { const B = ballOf(P, K.clues[0]); if (K.cells.some(x => !B.has(x))) return false; }
      if (P.coast) { const nb = new Set(); for (const x of K.cells) for (const d of P.adj[x]) if (!known[d]) nb.add(d); if (nb.size !== P.coast[K.clues[0]]) return false; }
    }
    for (let c = 0; c < P.N; c++) if (!known[c] && P.adj[c].every(d => !known[d])) return false;
    let first = known.indexOf(0);
    if (first < 0) return true;
    const seen = new Uint8Array(P.N), q = [first]; seen[first] = 1;
    for (let h = 0; h < q.length; h++) for (const d of P.adj[q[h]]) if (!known[d] && !seen[d]) { seen[d] = 1; q.push(d); }
    return q.length === known.filter(v => !v).length;
  }
  function hintRegions(P, known) {
    const r = P.ncol ? colourStep(P, known) : islandStep(P, known);
    if (!r || !r.cells.length) return null;
    return r;
  }

  // ---------- geometry helpers ----------
  function catmull(pts, extStart, extEnd) {
    pts = pts.map(p => [p[0], p[1]]);
    const unit = (a, b) => { const dx = a[0] - b[0], dy = a[1] - b[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
    if (extStart) { const d = unit(pts[0], pts[1]); pts.unshift([pts[0][0] + d[0] * extStart, pts[0][1] + d[1] * extStart]); }
    if (extEnd) { const n = pts.length, d = unit(pts[n - 1], pts[n - 2]); pts.push([pts[n - 1][0] + d[0] * extEnd, pts[n - 1][1] + d[1] * extEnd]); }
    const f = v => v.toFixed(1);
    let s = 'M' + f(pts[0][0]) + ',' + f(pts[0][1]);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || pts[i + 1];
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      s += ` C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(p2[0])},${f(p2[1])}`;
    }
    return s;
  }
  // clue badges in a chain running outward along a line's direction;
  // the first run sits farthest out so the clue reads toward the board
  function chain(p0, p1, clue, gap0, step) {
    const dx = p0[0] - p1[0], dy = p0[1] - p1[1], l = Math.hypot(dx, dy) || 1;
    const d = [dx / l, dy / l];
    return clue.map((v, idx) => {
      const j = clue.length - 1 - idx;
      return { v, x: p0[0] + d[0] * (gap0 + step * j), y: p0[1] + d[1] * (gap0 + step * j) };
    });
  }

  // ---------- Threads ----------
  // The web is a patch of the triangular lattice in axial coords (q, r).
  // Three thread directions; a thread is a maximal unbroken run of beads.
  const DIRS = [[1, 0], [0, 1], [1, -1]];
  const NB6 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
  const K = (q, r) => q + ',' + r;
  function latticeShape(rng, n) {
    const make = (pred, R) => {
      const set = new Set();
      for (let q = -R; q <= R; q++) for (let r = -R; r <= R; r++) if (pred(q, r, -q - r)) set.add(K(q, r));
      return set;
    };
    const hex = R => make((q, r, s) => Math.max(Math.abs(q), Math.abs(r), Math.abs(s)) <= R, R);
    const shapes = [
      ['Hexagon', R => hex(R), [2, 3]],
      ['Triangle', N => make((q, r) => q >= 0 && r >= 0 && q + r <= N - 1, N), [6, 7, 8, 9]],
      ['Rhombus', a => make((q, r) => q >= 0 && r >= 0 && q < a && r < a - (a > 5 ? 1 : 0), a), [5, 6, 7]],
      ['Star', a => make((q, r, s) => (q <= a && r <= a && s <= a) || (q >= -a && r >= -a && s >= -a), 2 * a), [2]],
      ['Trapezoid', R => make((q, r, s) => Math.max(Math.abs(q), Math.abs(r), Math.abs(s)) <= R && r >= 0, R), [3, 4]],
      ['Bowtie', N => make((q, r) => (q >= 0 && r >= 0 && q + r <= N - 1) || (q <= 0 && r <= 0 && q + r >= -(N - 1)), N), [4, 5]],
      ['Chevron', a => make((q, r) => (q >= 0 && q < a && r >= 0 && r < 3) || (r >= 0 && r < a && q >= 0 && q < 3), a), [5, 6, 7]],
    ];
    if (n <= 2) return { name: 'Hexagon', set: hex(2) };
    const [lo, hi] = n <= 5 ? [17, 28] : n <= 15 ? [22, 36] : [26, 42];
    if (rng() < 0.3) {
      // blob: grow from a seed, favouring spots with many neighbours
      const target = lo + Math.floor(rng() * (hi - lo + 1));
      const set = new Set([K(0, 0)]);
      while (set.size < target) {
        const front = new Map();
        for (const k of set) {
          const [q, r] = k.split(',').map(Number);
          for (const [dq, dr] of NB6) {
            const kk = K(q + dq, r + dr);
            if (set.has(kk)) continue;
            front.set(kk, (front.get(kk) || 0) + 1);
          }
        }
        let tot = 0; const ent = [...front].map(([k, c]) => { const w = c * c * c; tot += w; return [k, w]; });
        let x = rng() * tot;
        for (const [k, w] of ent) { x -= w; if (x <= 0) { set.add(k); break; } }
      }
      return { name: 'Blob', set };
    }
    const opts = [];
    for (const [name, f, params] of shapes) for (const p of params) {
      const set = f(p);
      if (set.size >= lo && set.size <= hi) opts.push({ name, set });
    }
    return opts[Math.floor(rng() * opts.length)];
  }
  function rot60(set, k) {
    const out = new Set();
    for (const key of set) {
      let [q, r] = key.split(',').map(Number);
      for (let i = 0; i < k; i++) { const s = -q - r; [q, r] = [-r, -s]; }
      out.add(K(q, r));
    }
    return out;
  }
  function buildLines(set, inactive) {
    // inactive: Set of "f|q,r" — bead not on a thread of direction f
    let changed = true, lines;
    while (changed) {
      changed = false;
      lines = [];
      const on = new Set();
      DIRS.forEach(([dq, dr], f) => {
        for (const key of set) {
          const [q, r] = key.split(',').map(Number);
          const act = (a, b) => set.has(K(a, b)) && !inactive.has(f + '|' + K(a, b));
          if (!act(q, r) || act(q - dq, r - dr)) continue; // start of a run
          const run = [];
          let a = q, b = r;
          while (act(a, b)) { run.push(K(a, b)); a += dq; b += dr; }
          if (run.length >= 2) { lines.push({ keys: run, f }); run.forEach(k => on.add(k)); }
        }
      });
      for (const key of [...set]) if (!on.has(key)) { set.delete(key); changed = true; }
    }
    return lines;
  }
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }
  // Put each clue chain on whichever end of its thread has room.
  function placeClues(P) {
    const { nodes, lines } = P;
    const segs = []; // [ax,ay,bx,by,lineIndex]
    lines.forEach((L, li) => {
      for (let j = 0; j + 1 < L.cells.length; j++) {
        const a = nodes[L.cells[j]], b = nodes[L.cells[j + 1]];
        segs.push([a.x, a.y, b.x, b.y, li]);
      }
    });
    const badges = []; // {x,y,li}
    const order = lines.map((L, li) => li).sort((a, b) => lines[b].clue.length - lines[a].clue.length);
    for (const li of order) {
      const L = lines[li];
      let best = null;
      for (const flip of [false, true]) {
        const cells = flip ? [...L.cells].reverse() : L.cells;
        const p0 = [nodes[cells[0]].x, nodes[cells[0]].y], p1 = [nodes[cells[1]].x, nodes[cells[1]].y];
        const clue = flip ? [...L.clue].reverse() : L.clue;
        for (const gap of [32, 28]) {
          const bs = chain(p0, p1, clue, gap, 21);
          const far = bs[0];
          let margin = 1e9;
          const near = (x, y, X, Y, r) => Math.abs(x - X) < r && Math.abs(y - Y) < r;
          check: {
            for (const b of bs) {
              for (const nd of nodes) if (near(nd.x, nd.y, b.x, b.y, 40)) { margin = Math.min(margin, Math.hypot(nd.x - b.x, nd.y - b.y) - 28); if (margin < 0) break check; }
              for (const o of badges) if (near(o.x, o.y, b.x, b.y, 30)) { margin = Math.min(margin, Math.hypot(o.x - b.x, o.y - b.y) - 24); if (margin < 0) break check; }
              for (const sg of segs) {
                if (sg[4] === li) continue;
                if (Math.min(sg[0], sg[2]) - 20 > b.x || Math.max(sg[0], sg[2]) + 20 < b.x || Math.min(sg[1], sg[3]) - 20 > b.y || Math.max(sg[1], sg[3]) + 20 < b.y) continue;
                margin = Math.min(margin, segDist(b.x, b.y, sg[0], sg[1], sg[2], sg[3]) - 13); if (margin < 0) break check;
              }
            }
            const x0 = Math.min(p0[0], far.x) - 24, x1 = Math.max(p0[0], far.x) + 24, y0 = Math.min(p0[1], far.y) - 24, y1 = Math.max(p0[1], far.y) + 24;
            for (let i = 0; i < nodes.length; i++) {
              const nd = nodes[i];
              if (i === cells[0] || nd.x < x0 || nd.x > x1 || nd.y < y0 || nd.y > y1) continue;
              margin = Math.min(margin, segDist(nd.x, nd.y, p0[0], p0[1], far.x, far.y) - 17); if (margin < 0) break check;
            }
            for (const o of badges) {
              if (o.x < x0 || o.x > x1 || o.y < y0 || o.y > y1) continue;
              margin = Math.min(margin, segDist(o.x, o.y, p0[0], p0[1], far.x, far.y) - 13); if (margin < 0) break check;
            }
          }
          const score = margin + (gap === 32 ? 2 : 0);
          if (margin >= 0 && (!best || score > best.score)) best = { score, flip, bs, cells, clue, p0, far };
        }
      }
      if (!best) return false;
      L.cells = best.cells; L.clue = best.clue; L.badges = best.bs;
      best.bs.forEach(b => badges.push({ x: b.x, y: b.y }));
      segs.push([best.p0[0], best.p0[1], best.far.x, best.far.y, li]);
    }
    return true;
  }
  function genThreads(n) {
    const rng = RNG(hashStr('threads:' + n));
    const s = 46;
    for (let attempt = 0; attempt < 400; attempt++) {
      const shape = latticeShape(rng, n);
      // pick a rotation that stands tall, to suit a portrait screen
      const rots = [0, 1, 2, 3, 4, 5].map(k => {
        const st = rot60(shape.set, k);
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
        for (const key of st) { const [q, r] = key.split(',').map(Number); const x = q + r / 2, y = r * 0.866; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        return { st, a: (x1 - x0 + 2) / (y1 - y0 + 2) };
      });
      const amin = Math.min(...rots.map(o => o.a));
      const good = rots.filter(o => o.a <= amin * 1.12);
      let set = good[Math.floor(rng() * good.length)].st;
      const tags = [];
      // holes: interior beads whose six neighbours are all present
      if (n >= 6 && rng() < 0.45) {
        const holes = set.size > 34 && rng() < 0.5 ? 2 : 1;
        let made = 0;
        for (let t = 0; t < 40 && made < holes; t++) {
          const keys = [...set];
          const k = keys[Math.floor(rng() * keys.length)];
          const [q, r] = k.split(',').map(Number);
          if (!NB6.every(([dq, dr]) => set.has(K(q + dq, r + dr)))) continue;
          set.delete(k); made++;
          // sometimes widen to a two-bead hole
          if (rng() < 0.3) {
            const [dq, dr] = NB6[Math.floor(rng() * 6)];
            const k2 = K(q + dq, r + dr);
            const ok2 = NB6.every(([a, b]) => { const kk = K(q + dq + a, r + dr + b); return kk === k || set.has(kk); });
            if (ok2) set.delete(k2);
          }
        }
        if (made) tags.push(made > 1 ? 'holes' : 'a hole');
      }
      // mixed density: one thread direction missing across part of the web
      const inactive = new Set();
      if (n >= 8 && rng() < 0.3) {
        const f = Math.floor(rng() * 3);
        const axis = (f + 1 + Math.floor(rng() * 2)) % 3;
        const coord = key => { const [q, r] = key.split(',').map(Number); return [q, r, -q - r][axis]; };
        const vals = [...set].map(coord).sort((a, b) => a - b);
        const cut = vals[Math.floor(vals.length / 2)];
        const side = rng() < 0.5;
        for (const key of set) if ((coord(key) > cut) === side) inactive.add(f + '|' + key);
        tags.push('a thin patch');
      }
      const lk = buildLines(set, inactive);
      if (set.size < 15) continue;
      const keys = [...set], idx = new Map(keys.map((k, i) => [k, i]));
      // geometry: lattice → plane, gentle warp and tilt
      const amp = 3 + rng() * 0.13 * s, k1 = s * (0.8 + rng() * 0.7), k2 = s * (0.8 + rng() * 0.7);
      const ph1 = rng() * 6.28, ph2 = rng() * 6.28, tilt = (rng() - 0.5) * 0.25;
      const nodes = keys.map(key => {
        const [q, r] = key.split(',').map(Number);
        const x = s * (q + r / 2), y = s * r * Math.sqrt(3) / 2;
        const x2 = x + amp * Math.sin(y / k1 + ph1), y2 = y + amp * Math.sin(x / k2 + ph2);
        return { q, r, x: x2 * Math.cos(tilt) - y2 * Math.sin(tilt), y: x2 * Math.sin(tilt) + y2 * Math.cos(tilt) };
      });
      const lines = lk.map(L => ({ cells: L.keys.map(k => idx.get(k)), cyclic: false, f: L.f }));
      const P = { kind: 'threads', n, nodes, lines, nodeR: 15, hitR: s * 0.62 };
      let found = false;
      for (let tries = 0; tries < 600 && !found; tries++) {
        const dens = 0.45 + rng() * 0.2, colours = n > 2 ? 2 : 1;
        const sol = nodes.map(() => (rng() < dens ? (colours === 2 && rng() < 0.5 ? 2 : 1) : 0));
        let ok = true;
        for (const L of lines) {
          L.clue = lineClue(L, sol);
          if (L.clue.length > (L.cells.length >= 8 ? 4 : 3)) { ok = false; break; }
        }
        if (!ok) continue;
        if (lines.filter(L => L.clue[0][0] === 0).length > lines.length / 4) continue;
        for (const L of lines) L.cands = candsFor(L.cells.length, L.clue);
        if (!solveLines(P, nodes.map(() => -1))) continue;
        if (!placeClues(P)) continue;
        P.sol = sol; found = true;
      }
      if (!found) continue;
      {
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
        const g = (x, y, r) => { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); };
        nodes.forEach(nd => g(nd.x, nd.y, 19));
        lines.forEach(L => L.badges.forEach(b => g(b.x, b.y, 13)));
        if (x1 - x0 > 470 || y1 - y0 > 620) continue;
      }
      for (const L of lines) {
        L.cands = candsFor(L.cells.length, L.clue);
        const pts = L.cells.map(c => [nodes[c].x, nodes[c].y]);
        L.path = catmull(pts, 36 + 21 * (L.clue.length - 1), 14);
      }
      P.cellCount = nodes.length;
      P.label = shape.name + (tags.length ? ' with ' + tags.join(' and ') : '') + ' · ' + nodes.length + ' beads';
      return P;
    }
    throw new Error('threads generation failed');
  }

  // ---------- Regions ----------
  const W = 340, H = 540;
  function clipPoly(poly, labs, px, py, nx, ny, j) {
    // keep points with (p - pt)·n <= 0
    const out = [], ol = [];
    const m = poly.length;
    for (let k = 0; k < m; k++) {
      const a = poly[k], b = poly[(k + 1) % m], L = labs[k];
      const da = (a[0] - px) * nx + (a[1] - py) * ny, db = (b[0] - px) * nx + (b[1] - py) * ny;
      const ina = da <= 0, inb = db <= 0;
      if (ina) { out.push(a); ol.push(L); }
      if (ina !== inb) {
        const t = da / (da - db);
        const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        out.push(p); ol.push(ina ? j : L);
      }
    }
    return [out, ol];
  }
  function voronoi(sites) {
    const cells = [];
    for (let i = 0; i < sites.length; i++) {
      let poly = [[0, 0], [W, 0], [W, H], [0, H]], labs = [-1, -1, -1, -1];
      const [sx, sy] = sites[i];
      for (let j = 0; j < sites.length; j++) {
        if (j === i) continue;
        const [tx, ty] = sites[j];
        const nx = tx - sx, ny = ty - sy;
        [poly, labs] = clipPoly(poly, labs, (sx + tx) / 2, (sy + ty) / 2, nx, ny, j);
        if (!poly.length) break;
      }
      cells.push({ poly, labs });
    }
    return cells;
  }
  function centroid(poly) {
    let a = 0, cx = 0, cy = 0;
    for (let k = 0; k < poly.length; k++) {
      const [x0, y0] = poly[k], [x1, y1] = poly[(k + 1) % poly.length];
      const cr = x0 * y1 - x1 * y0;
      a += cr; cx += (x0 + x1) * cr; cy += (y0 + y1) * cr;
    }
    a /= 2;
    return [cx / (6 * a), cy / (6 * a)];
  }

  function genRegions(n, salt) {
    const rng = RNG(hashStr('islands2:' + n + (salt || '')));
    const N = Math.min(42 + 3 * (n - 1), 84);
    const maxSize = 5 + Math.min(3, Math.floor(n / 8));
    const variant = variantFor(n);
    // two-colour boards carve bigger landmasses, later split into colours
    // two-colour boards carve bigger landmasses (later split); compact boards small, star-like islands
    const multi = variant === 'colours' || variant === 'colours3', ncol = variant === 'colours3' ? 3 : 2;
    const landMax = variant === 'colours' ? maxSize + 3 : variant === 'colours3' ? maxSize + 6 : variant === 'compact' ? 4 : maxSize;
    const buildMap = () => {
      let sites = [];
      for (let i = 0; i < N; i++) sites.push([10 + rng() * (W - 20), 10 + rng() * (H - 20)]);
      let cells;
      for (let it = 0; it < 14; it++) { cells = voronoi(sites); sites = cells.map(c => centroid(c.poly)); }
      cells = voronoi(sites);
      if (cells.some(c => c.poly.length < 3)) return null;
      const cents = cells.map(c => centroid(c.poly));
      const nbs = cells.map(() => new Set());
      cells.forEach((c, i) => {
        c.poly.forEach((p, k) => {
          const L = c.labs[k]; if (L < 0) return;
          const q = c.poly[(k + 1) % c.poly.length];
          if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 2) { nbs[i].add(L); nbs[L].add(i); }
        });
      });
      const adj = nbs.map(s => [...s]);
      // corners where three cells meet (with the point where they meet)
      const tris = [], triPts = [];
      for (let i = 0; i < N; i++) for (const j of adj[i]) if (j > i) for (const k of adj[j]) if (k > j && nbs[i].has(k)) {
        let pt = null;
        for (const p of cells[i].poly) {
          const near = poly => poly.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1.5);
          if (near(cells[j].poly) && near(cells[k].poly)) { pt = p; break; }
        }
        if (pt) { tris.push([i, j, k]); triPts.push(pt); }
      }
      return { cells, cents, nbs, adj, tris, triPts };
    };
    let map = null;
    for (let attempt = 0; attempt < 300; attempt++) {
      // evenly spaced organic cells (Lloyd-relaxed Voronoi); a map is reused
      // for several carving attempts because building it is the slow part
      if (attempt % 12 === 0 || !map) map = buildMap();
      if (!map) continue;
      const { cells, cents, nbs, adj, tris, triPts } = map;
      // carve a connected sea through solid land, keeping every sea cell on a
      // coast (touching land), until every remaining island is small
      const isl = new Array(N).fill(1);
      const triOf = Array.from({ length: N }, () => []);
      tris.forEach(t => t.forEach(x => triOf[x].push(t)));
      // x can turn to sea only if it keeps a land neighbour and no sea
      // neighbour loses its last bit of coast
      const makesPool = x => {
        if (!adj[x].some(d => isl[d])) return true;
        return adj[x].some(d => !isl[d] && !adj[d].some(e => e !== x && isl[e]));
      };
      const islandsBy = () => {
        const id = new Int32Array(N).fill(-1), sizes = [];
        for (let s = 0; s < N; s++) {
          if (!isl[s] || id[s] >= 0) continue;
          const q = [s]; id[s] = sizes.length;
          for (let h = 0; h < q.length; h++) for (const d of adj[q[h]]) if (isl[d] && id[d] < 0) { id[d] = sizes.length; q.push(d); }
          sizes.push(q.length);
        }
        return { id, sizes };
      };
      // would turning x to sea leave some neighbouring land cell on its own?
      const makesSingle = x => {
        isl[x] = 0;
        const bad = adj[x].some(d => isl[d] && !adj[d].some(e => isl[e]));
        isl[x] = 1;
        return bad;
      };
      isl[Math.floor(rng() * N)] = 0;
      let ok = false;
      for (let guard = 0; guard < 2 * N; guard++) {
        const { id, sizes } = islandsBy();
        if (Math.max(0, ...sizes) <= landMax) { ok = true; break; }
        // candidate sea cells: land touching the sea, not forming a pool;
        // favour cells inside oversized islands
        const cand = [];
        for (let x = 0; x < N; x++) {
          if (!isl[x] || !adj[x].some(d => !isl[d]) || makesPool(x)) continue;
          // avoid chipping off single-cell islands: they start finished and make boards easy
          const w = sizes[id[x]] > landMax ? 4 + rng() * 4 : rng();
          cand.push([w, x]);
        }
        if (!cand.length) break;
        cand.sort((p, q) => q[0] - p[0]);
        isl[cand[0][1]] = 0;
      }
      if (!ok) continue;
      // grow single-cell islands to two cells where a neighbouring sea cell can
      // join without touching another island or splitting the sea
      const seaConnected = () => {
        let s0 = -1, total = 0;
        for (let i = 0; i < N; i++) if (!isl[i]) { total++; if (s0 < 0) s0 = i; }
        if (s0 < 0) return false;
        const seen = new Uint8Array(N), q = [s0]; seen[s0] = 1;
        for (let h = 0; h < q.length; h++) for (const d of adj[q[h]]) if (!isl[d] && !seen[d]) { seen[d] = 1; q.push(d); }
        return q.length === total;
      };
      for (const s of shuffle([...Array(N).keys()], rng)) {
        if (!isl[s] || adj[s].some(d => isl[d])) continue; // not a single
        for (const t of shuffle(adj[s].slice(), rng)) {
          if (isl[t] || adj[t].some(d => d !== s && isl[d])) continue;
          isl[t] = 1;
          // every sea cell must still touch land
          const coastOk = adj[t].every(d => isl[d] || adj[d].some(e => isl[e]));
          if (coastOk && seaConnected()) break;
          isl[t] = 0;
        }
      }
      // two-colour boards: split each landmass into a coral and a blue part
      const sol = isl.slice();
      if (multi) {
        const seenL = new Uint8Array(N);
        let fine = true;
        for (let s = 0; s < N && fine; s++) {
          if (!isl[s] || seenL[s]) continue;
          const q = [s]; seenL[s] = 1;
          for (let h = 0; h < q.length; h++) for (const d of adj[q[h]]) if (isl[d] && !seenL[d]) { seenL[d] = 1; q.push(d); }
          if (q.length > maxSize || (q.length >= 3 && rng() < 0.8)) {
            // grow coral and blue from two far-apart seeds at once
            const a0 = q[Math.floor(rng() * q.length)];
            const far = new Map([[a0, 0]]), bq = [a0];
            for (let h = 0; h < bq.length; h++) for (const d of adj[bq[h]]) if (isl[d] && !far.has(d)) { far.set(d, far.get(bq[h]) + 1); bq.push(d); }
            const b0 = bq[bq.length - 1];
            for (const x of q) sol[x] = 0;
            sol[a0] = 1; sol[b0] = 2;
            const fq = [a0, b0];
            if (ncol === 3 && q.length >= 5) {
              // a third seed: the cell farthest from both others
              const dA = far, dB = new Map([[b0, 0]]), cq = [b0];
              for (let h = 0; h < cq.length; h++) for (const d of adj[cq[h]]) if (isl[d] && !dB.has(d)) { dB.set(d, dB.get(cq[h]) + 1); cq.push(d); }
              let c0 = -1, bestD = -1;
              for (const x of q) { const m = Math.min(dA.get(x), dB.get(x)); if (m > bestD) { bestD = m; c0 = x; } }
              if (bestD >= 2) { sol[c0] = 3; fq.push(c0); }
            }
            for (let h = 0; h < fq.length; h++) for (const d of shuffle(adj[fq[h]].slice(), rng)) if (isl[d] && !sol[d]) { sol[d] = sol[fq[h]]; fq.push(d); }
          } else {
            const k = 1 + Math.floor(rng() * ncol);
            for (const x of q) sol[x] = k;
          }
        }
        if (!fine) continue;
      }
      // one number per island (connected cells of one colour)
      const num = new Array(N).fill(0), col = new Array(N).fill(0), coast = new Array(N).fill(0), seen = new Uint8Array(N);
      let islands = 0, tooBig = false, notCompact = false;
      const graphDist = s => { const dd = new Int32Array(N).fill(-1), q = [s]; dd[s] = 0; for (let h = 0; h < q.length; h++) for (const d of adj[q[h]]) if (dd[d] < 0) { dd[d] = dd[q[h]] + 1; q.push(d); } return dd; };
      for (let s = 0; s < N; s++) {
        if (!sol[s] || seen[s]) continue;
        const k = sol[s], q = [s]; seen[s] = 1;
        for (let h = 0; h < q.length; h++) for (const d of adj[q[h]]) if (sol[d] === k && !seen[d]) { seen[d] = 1; q.push(d); }
        if (q.length > maxSize) tooBig = true;
        let at = q[Math.floor(rng() * q.length)];
        if (variant === 'compact') {
          // the number sits at the island's centre; every cell touches it
          let best = 1e9;
          for (const x of shuffle(q.slice(), rng)) { const dd = graphDist(x), ecc = Math.max(...q.map(y => dd[y])); if (ecc < best) { best = ecc; at = x; } }
          if (best > 1) notCompact = true;
        }
        num[at] = q.length; col[at] = k;
        const nb = new Set(); for (const x of q) for (const d of adj[x]) if (!sol[d]) nb.add(d);
        coast[at] = nb.size;
        islands++;
      }
      if (tooBig || notCompact) continue;
      const sizes = num.filter(v => v);
      if (sizes.filter(v => v === 1).length > Math.max(1, Math.round(sizes.length / 4))) continue; // few islands start finished
      const P = { kind: 'regions', n, W, H, N, adj, tris, triPts, num, col, sol,
        cells: cells.map((c, i) => ({ poly: c.poly, c: cents[i] })) };
      if (variant) P.variant = variant;
      if (multi) P.ncol = ncol;
      if (variant === 'compact') P.radius = 1;
      if (variant === 'coast') { P.coast = coast; P.coastOnly = true; }
      // legacy shape used by the page: per-cell neighbourhood and number
      P.clues = cells.map((c, i) => ({ idx: i, nb: [i, ...adj[i]], v: num[i], shown: num[i] > 0 }));
      // The coast rule alone leaves many boards ambiguous, so reveal a few sea
      // cells (only as many as needed for one logical solution), then trim.
      P.given = [];
      const run = () => {
        if (multi) {
          const dm = new Array(N).fill(1 | LAND(P));
          for (let x = 0; x < N; x++) if (num[x]) dm[x] = 1 << col[x];
          for (const g of P.given) dm[g] = 1;
          return solveColour(P, dm) ? null : dm.map(d => (single(d) ? 0 : -1));
        }
        const k = new Array(N).fill(-1); for (const g of P.given) k[g] = 0; return solveRegions(P, k) ? null : k;
      };
      let stuck = run(), guard = 0;
      while (stuck && guard++ < N) {
        const cand = [];
        for (let x = 0; x < N; x++) if (stuck[x] < 0 && !sol[x]) cand.push(x);
        if (!cand.length) break;
        // the most informative reveal: a sea cell amid the most open cells
        let best = -1, bs = -1;
        for (const x of cand) { const s = adj[x].filter(d => stuck[d] < 0).length + rng(); if (s > bs) { bs = s; best = x; } }
        P.given.push(best);
        stuck = run();
      }
      if (stuck) continue;
      for (const g of shuffle(P.given.slice(), rng)) {
        P.given = P.given.filter(x => x !== g);
        if (run()) P.given.push(g);
      }
      // compact boards lean on the touch rule: at most two given sea cells
      if (P.given.length > (variant === 'compact' ? 2 : Math.max(3, N * (multi ? 0.3 : 0.12)))) continue;
      P.cellCount = N;
      const vname = { colours: 'Two colours', colours3: 'Three colours', compact: 'Compact islands', coast: 'Coastlines only' }[variant];
      P.label = (vname ? 'Curveball: ' + vname + ' · ' : '') + N + ' cells · ' + islands + ' islands';
      return P;
    }
    throw new Error('regions generation failed');
  }

  // a rare seed can fail to yield a board; fall back to a derived seed
  function genRegionsSafe(n) {
    for (const salt of ['', ':b', ':c', ':d']) { try { return genRegions(n, salt); } catch (e) {} }
    throw new Error('regions generation failed');
  }
  function generate(kind, n) {
    return kind === 'threads' ? genThreads(n) : genRegionsSafe(n);
  }
  function hint(P, known) { return P.kind === 'regions' ? hintRegions(P, known) : hintLines(P, known); }

  const api = { generate, hint, runs, cycRuns, lineClue, clueKey, solveLines, solveRegions, checkIslands, islandComps, RNG, hashStr, variantFor, ballOf, colourComps, colourStep, solveColour, checkColour, colourDomains };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Deduce = api;
})(typeof self !== 'undefined' ? self : this);
