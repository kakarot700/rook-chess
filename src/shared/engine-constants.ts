// Engine elo bounds shared by client panels. Kept out of src/app/computer.ts
// so importing a constant never pulls the Stockfish loader into a chunk.
export const COMPUTER_ELO_MIN = 1320
export const COMPUTER_ELO_MAX = 3190
export const COMPUTER_ELO_DEFAULT = 1600
