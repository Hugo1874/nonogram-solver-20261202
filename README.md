[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/Hugo1874/nonogram-solver-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/Hugo1874/nonogram-solver-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

# Nonogram Solver

Entry for the make.fun bounty **"Build the best nonogram solver, 2 December 2026"**
(`nonogram-solver-01-run-20261202`).

`main.ts` is a self-contained nonogram solver (Node 22, no dependencies),
written from scratch. It answers a whole set of 10 puzzles in one run,
reading `/input/<id>/puzzle.txt` and writing `/output/<id>/solution.txt`.

## How it works

1. **Line solving by automaton DP.** Each row/column clue is compiled into a
   (block, run-length) automaton; a forward/backward dynamic program over its
   states computes exactly which cells are filled in every valid placement
   and which are empty in every valid placement.
2. **Propagation.** Those deductions are pushed through a work queue of
   dirty lines until a fixed point. Trials seed the queue with only the
   lines through the changed cell.
3. **Fully probing with consensus.** Unknown cells are tentatively assigned
   and propagated: a contradiction fixes the opposite value, and a cell
   determined to the same value under both branches of a probe is fixed by
   consensus.
4. **Backtracking search** with propagation (and a small probing pass over
   the most constrained line) at every node, branching on the most
   constrained cell.

## Determinism

Every budget is counted in work units — line solves, probe trials, search
nodes — never in wall-clock time, and nothing reads the clock or the
environment. Two executions on the same set write byte-identical outputs.
Puzzles are solved smallest first under one shared work budget sized to
stay well inside the set's 60-second wall; a puzzle that exhausts its
budget is still answered, with its best partial grid (unknown cells
empty), so every instance is always answered in the required format.

## Practice results

On the kit's practice set the solver scores **600,000 / 1,000,000**
(every puzzle up to 50×50 solved), against the house baseline
line-guess 1.0.0's 200,000, in about 15 seconds of the 60-second budget.
On three extra sets drawn with the kit's own generator it scores
600,000, 600,000 and 400,000 (the baseline scores 400,000 on the third
set, solving the same four puzzles).

## Licence

MIT — see `LICENSE`.
