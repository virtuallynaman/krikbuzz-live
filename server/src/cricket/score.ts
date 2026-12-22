export const teams = [
  {
    name: "Mumbai Mavericks",
    players: [
      "Aarav",
      "Dev",
      "Kabir",
      "Neel",
      "Rohan",
      "Arjun",
      "Sahil",
      "Vihaan",
      "Yash",
      "Ishan",
      "Manav",
    ],
  },
  {
    name: "Bengaluru Blazers",
    players: [
      "Aditya",
      "Vikram",
      "Kiran",
      "Nikhil",
      "Bharat",
      "Varun",
      "Ravi",
      "Pranav",
      "Akash",
      "Surya",
      "Raj",
    ],
  },
] as const;

export const oversPerInnings = 5;
type BatRuns = 0 | 1 | 2 | 3 | 4 | 6;
export type Delivery =
  | { kind: "legal" | "noBall"; batRuns: BatRuns }
  | { kind: "wide" | "bowled"; batRuns: 0 };

export function startInnings(target: number | null = null) {
  return {
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    deliveries: 0,
    striker: 0,
    nonStriker: 1,
    freeHit: false,
    target,
  };
}
export type Innings = ReturnType<typeof startInnings>;

export function finished(s: Innings) {
  return (
    s.legalBalls >= 6 * oversPerInnings ||
    s.wickets >= 10 ||
    (s.target !== null && s.runs >= s.target)
  );
}

export function score(s: Innings) {
  return {
    runs: s.runs,
    wickets: s.wickets,
    legalBalls: s.legalBalls,
    overs: Math.floor(s.legalBalls / 6) + "." + (s.legalBalls % 6),
    runRate: s.legalBalls
      ? Number(((s.runs * 6) / s.legalBalls).toFixed(2))
      : 0,
  };
}

// The simulator models one-run wides, bat runs, no-balls and bowled dismissals.
export function apply(s: Innings, d: Delivery) {
  if (finished(s)) throw Error("Innings complete");
  const wicket = d.kind === "bowled";
  if (wicket && s.freeHit) throw Error("Cannot be bowled on a free hit");
  const isLegal = d.kind === "legal" || wicket;
  const extras = isLegal ? 0 : 1;
  // A winning no-ball penalty ends the chase before any bat runs count.
  const batRuns =
    d.kind === "noBall" && s.target === s.runs + 1 ? 0 : d.batRuns;
  const runs = batRuns + extras;
  const next = {
    ...s,
    runs: s.runs + runs,
    legalBalls: s.legalBalls + Number(isLegal),
    deliveries: s.deliveries + 1,
    wickets: s.wickets + Number(wicket),
    freeHit: !isLegal && (s.freeHit || d.kind === "noBall"),
  };
  const overComplete = isLegal && next.legalBalls % 6 === 0;
  if (wicket && next.wickets < 10) next.striker = next.wickets + 1;
  // Odd completed runs and a change of ends cancel each other.
  if ((batRuns % 2 === 1) !== overComplete)
    [next.striker, next.nonStriker] = [next.nonStriker, next.striker];
  const inningsEnded = finished(next);
  const gameEnded = inningsEnded && s.target !== null;
  const batting = s.target === null ? 0 : 1;
  const event = {
    innings: batting + 1,
    over: Math.floor(s.legalBalls / 6) + 1,
    ball: (s.legalBalls % 6) + 1,
    battingTeam: teams[batting].name,
    batter: teams[batting].players[s.striker],
    bowler: teams[1 - batting].players[10 - Math.floor(s.legalBalls / 6)],
    kind: d.kind,
    batRuns,
    extras,
    runs,
    isLegal,
    wicket,
    freeHit: s.freeHit,
    target: s.target,
    score: score(next),
    overComplete,
    inningsEnded,
    gameEnded,
    result: !gameEnded
      ? null
      : next.runs >= s.target!
        ? "chased"
        : next.runs === s.target! - 1
          ? "tie"
          : "defended",
  };
  return { next, event };
}
