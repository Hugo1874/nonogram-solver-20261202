// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// Written from scratch. Strategy, in the spirit of the published strong solvers
// (pbnsolve, LalaFrogKK, FastNonogramSolver) but independently implemented:
//   1. Line solving by an automaton DP over (block, run-length) states: for one
//      row or column it computes exactly which cells are filled in every valid
//      placement and which are empty in every valid placement.
//   2. Constraint propagation of those deductions to a fixed point. Trials
//      seed the propagation with only the lines through the changed cell.
//   3. Fully probing: tentatively set an unknown cell, propagate, and fix the
//      opposite value on contradiction (a probe that completes the grid is
//      adopted as the solution).
//   4. Depth-first search with propagation at every node, branching on a cell
//      of the most constrained line.
// Determinism: all budgets are counted in work units (line solves, probe
// trials, search nodes), never in wall-clock time, so two executions of this
// program on the same set write byte-identical outputs. If a budget runs out
// the best partial grid found is written (unknown cells empty), so every
// instance is always answered in the required format.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------------------
// Line model. For a clue [b0, b1, ..., b(k-1)] the automaton states are
// (j, r): about to place block j, with r cells of it already laid (r = 0 means
// "in a gap before block j"). State id of (j, r) is off[j] + r; the accepting
// states are (k, 0) and (k-1, b(k-1)). transE/transF give the state reached by
// laying an empty / filled cell, or -1 when the state forbids it.
// ---------------------------------------------------------------------------
function makeLine(clue) {
  const k = clue.length;
  const off = new Int32Array(k + 1);
  let s = 0;
  for (let j = 0; j < k; j++) {
    off[j] = s;
    s += clue[j] + 1;
  }
  off[k] = s;
  s += 1;
  const transE = new Int32Array(s).fill(-1);
  const transF = new Int32Array(s).fill(-1);
  for (let j = 0; j <= k; j++) {
    const maxR = j < k ? clue[j] : 0;
    for (let r = 0; r <= maxR; r++) {
      const id = off[j] + r;
      if (r === 0) transE[id] = id;
      else if (j < k && r === clue[j]) transE[id] = off[j + 1];
      if (j < k && r < clue[j]) transF[id] = id + 1;
    }
  }
  return { clue, k, off, states: s, transE, transF, fwd: null, bwd: null, len: 0 };
}

// Solve one line exactly. `cells` is an Int8Array of length n holding
// UNKNOWN/FILLED/EMPTY; deductions are written back into it.
// Returns -1 on contradiction, otherwise the number of cells determined.
function solveLine(L, cells, n) {
  const { k, off, states: S, transE, transF } = L;
  if (L.fwd === null || L.len !== n) {
    L.fwd = new Uint8Array((n + 1) * S);
    L.bwd = new Uint8Array((n + 1) * S);
    L.len = n;
  }
  const fwd = L.fwd;
  const bwd = L.bwd;
  fwd.fill(0);
  bwd.fill(0);
  fwd[0] = 1; // state (0, 0)
  for (let i = 0; i < n; i++) {
    const cell = cells[i];
    const base = i * S;
    const next = (i + 1) * S;
    if (cell === UNKNOWN) {
      for (let s = 0; s < S; s++) {
        if (!fwd[base + s]) continue;
        const te = transE[s];
        if (te >= 0) fwd[next + te] = 1;
        const tf = transF[s];
        if (tf >= 0) fwd[next + tf] = 1;
      }
    } else if (cell === EMPTY) {
      for (let s = 0; s < S; s++) {
        if (!fwd[base + s]) continue;
        const te = transE[s];
        if (te >= 0) fwd[next + te] = 1;
      }
    } else {
      for (let s = 0; s < S; s++) {
        if (!fwd[base + s]) continue;
        const tf = transF[s];
        if (tf >= 0) fwd[next + tf] = 1;
      }
    }
  }
  const acc = n * S;
  bwd[acc + off[k]] = 1;
  if (k > 0) bwd[acc + off[k - 1] + L.clue[k - 1]] = 1;
  for (let i = n - 1; i >= 0; i--) {
    const cell = cells[i];
    const base = i * S;
    const next = (i + 1) * S;
    if (cell === UNKNOWN) {
      for (let s = 0; s < S; s++) {
        const te = transE[s];
        if (te >= 0 && bwd[next + te]) {
          bwd[base + s] = 1;
          continue;
        }
        const tf = transF[s];
        if (tf >= 0 && bwd[next + tf]) bwd[base + s] = 1;
      }
    } else if (cell === EMPTY) {
      for (let s = 0; s < S; s++) {
        const te = transE[s];
        if (te >= 0 && bwd[next + te]) bwd[base + s] = 1;
      }
    } else {
      for (let s = 0; s < S; s++) {
        const tf = transF[s];
        if (tf >= 0 && bwd[next + tf]) bwd[base + s] = 1;
      }
    }
  }
  if (!fwd[acc + off[k]] && !(k > 0 && fwd[acc + off[k - 1] + L.clue[k - 1]])) {
    return -1;
  }
  let changed = 0;
  for (let i = 0; i < n; i++) {
    if (cells[i] !== UNKNOWN) continue;
    const base = i * S;
    const next = (i + 1) * S;
    let canF = false;
    let canE = false;
    for (let s = 0; s < S && !(canF && canE); s++) {
      if (!fwd[base + s]) continue;
      if (!canE) {
        const te = transE[s];
        if (te >= 0 && bwd[next + te]) canE = true;
      }
      if (!canF) {
        const tf = transF[s];
        if (tf >= 0 && bwd[next + tf]) canF = true;
      }
    }
    if (!canF && !canE) return -1;
    if (canF && !canE) {
      cells[i] = FILLED;
      changed++;
    } else if (canE && !canF) {
      cells[i] = EMPTY;
      changed++;
    }
  }
  return changed;
}

// ---------------------------------------------------------------------------
// Puzzle and propagation.
// ---------------------------------------------------------------------------
function makePuzzle(width, height, rowClues, colClues) {
  return {
    W: width,
    H: height,
    rowLines: rowClues.map(makeLine),
    colLines: colClues.map(makeLine),
  };
}

// Propagate line deductions to a fixed point, mutating `grid`. When
// `seedCells` is an array of cell indices, only the lines through those cells
// start out dirty (the grid must already be propagated elsewhere); when null,
// every line starts dirty. `work` is the shared counter {lines, cap}: on cap
// the propagation stops early — sound, since every deduction made is a true
// consequence — and reports 'stuck'.
// Returns {status: 'solved' | 'stuck' | 'contradiction', unknowns}.
function propagate(P, grid, work, seedCells) {
  const { W, H } = P;
  const inQ = new Uint8Array(H + W);
  const stack = new Int32Array(H + W);
  let sp = 0;
  const push = (id) => {
    if (!inQ[id]) {
      stack[sp++] = id;
      inQ[id] = 1;
    }
  };
  if (seedCells === null) {
    for (let y = 0; y < H; y++) push(y);
    for (let x = 0; x < W; x++) push(H + x);
  } else {
    for (const i of seedCells) {
      push(Math.floor(i / W));
      push(H + (i % W));
    }
  }
  const line = new Int8Array(Math.max(W, H));
  const prev = new Int8Array(Math.max(W, H));
  while (sp > 0) {
    const id = stack[--sp];
    inQ[id] = 0;
    if (work.lines >= work.cap) break;
    work.lines++;
    if (id < H) {
      const y = id;
      const base = y * W;
      for (let x = 0; x < W; x++) {
        line[x] = grid[base + x];
        prev[x] = line[x];
      }
      if (solveLine(P.rowLines[y], line, W) < 0) {
        return { status: 'contradiction', unknowns: -1 };
      }
      for (let x = 0; x < W; x++) {
        if (line[x] !== prev[x]) {
          grid[base + x] = line[x];
          push(H + x);
        }
      }
    } else {
      const x = id - H;
      for (let y = 0; y < H; y++) {
        line[y] = grid[y * W + x];
        prev[y] = line[y];
      }
      if (solveLine(P.colLines[x], line, H) < 0) {
        return { status: 'contradiction', unknowns: -1 };
      }
      for (let y = 0; y < H; y++) {
        if (line[y] !== prev[y]) {
          grid[y * W + x] = line[y];
          push(y);
        }
      }
    }
  }
  let unknowns = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) unknowns++;
  return { status: unknowns === 0 ? 'solved' : 'stuck', unknowns };
}

// Unknown-cell counts per row and column of a grid.
function lineUnknowns(P, grid) {
  const { W, H } = P;
  const rowU = new Int32Array(H);
  const colU = new Int32Array(W);
  for (let y = 0; y < H; y++) {
    const base = y * W;
    for (let x = 0; x < W; x++) {
      if (grid[base + x] === UNKNOWN) {
        rowU[y]++;
        colU[x]++;
      }
    }
  }
  return { rowU, colU };
}

// ---------------------------------------------------------------------------
// Fully probing. Repeatedly: order the unknown cells by how constrained their
// row and column are, tentatively assign each in turn and propagate; a
// contradiction fixes the opposite value for real. A probe that solves the
// puzzle hands back the solved grid. Mutates `grid`.
// budget: {trials}. Returns {status, grid}.
// ---------------------------------------------------------------------------
function probing(P, grid, work, budget) {
  // Passes over the candidate list. A fix found mid-pass is applied at once
  // and the scan continues: constraints only ever grow, so a contradiction
  // proved for a cell earlier in the pass stays proved. A pass with no fix
  // ends probing.
  for (;;) {
    const { rowU, colU } = lineUnknowns(P, grid);
    const cand = [];
    for (let y = 0; y < P.H; y++) {
      if (rowU[y] === 0) continue;
      const base = y * P.W;
      for (let x = 0; x < P.W; x++) {
        if (grid[base + x] === UNKNOWN) {
          cand.push({ i: base + x, key: rowU[y] + colU[x] });
        }
      }
    }
    if (cand.length === 0) return { status: 'solved', grid };
    cand.sort((a, b) => a.key - b.key || a.i - b.i);
    let fixedAny = false;
    for (const { i } of cand) {
      if (grid[i] !== UNKNOWN) continue;
      if (budget.trials <= 0 || work.lines >= work.cap) {
        return { status: 'stuck', grid };
      }
      budget.trials -= 2;
      const trials = [];
      let fixed = 0;
      for (const v of [FILLED, EMPTY]) {
        const trial = grid.slice();
        trial[i] = v;
        const r = propagate(P, trial, work, [i]);
        if (r.status === 'solved') return { status: 'solved', grid: trial };
        if (r.status === 'contradiction') {
          fixed = v === FILLED ? EMPTY : FILLED;
          break;
        }
        trials.push(trial);
      }
      if (fixed !== 0) {
        grid[i] = fixed;
        const rr = propagate(P, grid, work, [i]);
        if (rr.status === 'solved') return { status: 'solved', grid };
        if (rr.status === 'contradiction') {
          return { status: 'contradiction', grid }; // cannot happen
        }
        fixedAny = true;
      } else if (trials.length === 2) {
        // Consensus: a cell determined to the same value under both values
        // of the probed cell holds that value in every solution, so it can
        // be fixed for real.
        const [a, b] = trials;
        const seeds = [];
        for (let j = 0; j < grid.length; j++) {
          if (grid[j] === UNKNOWN && a[j] !== UNKNOWN && a[j] === b[j]) {
            grid[j] = a[j];
            seeds.push(j);
          }
        }
        if (seeds.length > 0) {
          const rr = propagate(P, grid, work, seeds);
          if (rr.status === 'solved') return { status: 'solved', grid };
          if (rr.status === 'contradiction') {
            return { status: 'contradiction', grid }; // cannot happen
          }
          fixedAny = true;
        }
      }
    }
    if (!fixedAny) return { status: 'stuck', grid };
  }
}

// ---------------------------------------------------------------------------
// Backtracking search with propagation at every node, plus a small probing
// pass over the most constrained line's cells before branching (cheap, and
// it prunes the tree hard on these weakly-propagating random puzzles).
// `grid` must already be propagated and stuck. Returns a solved grid or
// null. budget: {nodes}.
// ---------------------------------------------------------------------------
function search(P, grid, work, budget, depth = 0) {
  if (budget.nodes <= 0 || depth > 400 || work.lines >= work.cap) return null;
  budget.nodes--;
  work.lines += 25; // charge the node's own overhead to the shared budget
  // Probing-lite: find the most constrained line and probe its cells.
  {
    const { rowU, colU } = lineUnknowns(P, grid);
    let bestLine = -1;
    let bestU = Infinity;
    for (let y = 0; y < P.H; y++) {
      if (rowU[y] > 0 && rowU[y] < bestU) {
        bestU = rowU[y];
        bestLine = y;
      }
    }
    for (let x = 0; x < P.W; x++) {
      if (colU[x] > 0 && colU[x] < bestU) {
        bestU = colU[x];
        bestLine = P.H + x;
      }
    }
    if (bestLine >= 0) {
      const cells = [];
      if (bestLine < P.H) {
        const base = bestLine * P.W;
        for (let x = 0; x < P.W; x++) {
          if (grid[base + x] === UNKNOWN) cells.push(base + x);
        }
      } else {
        const x = bestLine - P.H;
        for (let y = 0; y < P.H; y++) {
          if (grid[y * P.W + x] === UNKNOWN) cells.push(y * P.W + x);
        }
      }
      for (const i of cells) {
        if (grid[i] !== UNKNOWN) continue;
        for (const v of [FILLED, EMPTY]) {
          const trial = grid.slice();
          trial[i] = v;
          const r = propagate(P, trial, work, [i]);
          if (r.status === 'solved') return trial;
          if (r.status === 'contradiction') {
            grid[i] = v === FILLED ? EMPTY : FILLED;
            const rr = propagate(P, grid, work, [i]);
            if (rr.status === 'solved') return grid;
            if (rr.status === 'contradiction') return null;
            break;
          }
        }
      }
    }
  }
  const { rowU, colU } = lineUnknowns(P, grid);
  let best = -1;
  let bestKey = Infinity;
  for (let y = 0; y < P.H; y++) {
    if (rowU[y] === 0) continue;
    const base = y * P.W;
    for (let x = 0; x < P.W; x++) {
      if (grid[base + x] === UNKNOWN) {
        const key = rowU[y] + colU[x];
        if (key < bestKey) {
          bestKey = key;
          best = base + x;
        }
      }
    }
  }
  if (best < 0) return grid; // no unknowns: solved
  for (const v of [FILLED, EMPTY]) {
    const trial = grid.slice();
    trial[best] = v;
    const r = propagate(P, trial, work, [best]);
    if (r.status === 'solved') return trial;
    if (r.status === 'stuck') {
      const out = search(P, trial, work, budget, depth + 1);
      if (out !== null) return out;
    }
    if (budget.nodes <= 0) return null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// One puzzle end to end. Budgets scale with the puzzle's area, in work units.
// ---------------------------------------------------------------------------
function solvePuzzle(P, work) {
  const area = P.W * P.H;
  const grid = new Int8Array(area);
  let r = propagate(P, grid, work, null);
  if (r.status === 'solved') return grid;
  if (r.status === 'contradiction') return grid; // unreachable for drawn puzzles
  const probeBudget = {
    trials: area <= 625 ? 6000 : area <= 2500 ? 20000 : 8000,
  };
  const pr = probing(P, grid, work, probeBudget);
  if (pr.status === 'solved') return pr.grid;
  const nodeBudget = { nodes: area <= 625 ? 20000 : area <= 2500 ? 20000 : 1200 };
  const out = search(P, pr.grid, work, nodeBudget);
  if (out !== null) return out;
  return pr.grid; // best partial grid; unknowns are written empty
}

function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return {
    width,
    height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

function gridText(P, grid) {
  const out = [];
  for (let y = 0; y < P.H; y++) {
    let row = '';
    const base = y * P.W;
    for (let x = 0; x < P.W; x++) row += grid[base + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// One shared work budget across the whole set, counted in line solves: the
// wall is budgeted by work, never by the clock. Sized so the whole set stays
// far inside the 60 s wall even on a slower machine.
const work = { lines: 0, cap: 400000 };

const jobs = [];
for (const id of readdirSync(I).sort()) {
  const p = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  jobs.push({ id, puzzle: makePuzzle(p.width, p.height, p.rows, p.cols) });
}
// Small puzzles first: they are cheap and bank their points before the shared
// work budget is spent on the large ones.
jobs.sort(
  (a, b) =>
    a.puzzle.W * a.puzzle.H - b.puzzle.W * b.puzzle.H ||
    (a.id < b.id ? -1 : 1),
);
for (const { id, puzzle } of jobs) {
  let grid;
  try {
    grid = solvePuzzle(puzzle, work);
  } catch {
    // Never leave an instance unanswered: fall back to an all-empty grid of
    // the right shape, which is at least in the required format.
    grid = new Int8Array(puzzle.W * puzzle.H).fill(EMPTY);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
