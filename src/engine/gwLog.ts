// Your own Guild War results, and a fit of Outlook to how often it actually won.
//
// Outlook is a hand-weighted heuristic. Once enough fights are logged, a
// one-feature logistic fit turns it into "teams at this Outlook won X% for
// you". Below MIN_RESULTS the fit is too noisy to show.
export interface GwResult {
  at: string;
  team: string[];
  enemies: string[];
  outlook: number;
  firstTurn?: number;
  kill?: number;
  won: boolean;
}

export const MIN_RESULTS = 30;

export interface Calibration { n: number; wins: number; a: number; b: number; ok: boolean }

const x = (outlook: number) => (outlook - 50) / 10;
const sig = (z: number) => 1 / (1 + Math.exp(-z));

/** Logistic fit of win ~ outlook by Newton steps, lightly regularized so a lopsided log can't run off to infinity. */
export function calibrate(results: GwResult[]): Calibration {
  const n = results.length, wins = results.filter((r) => r.won).length;
  let a = 0, b = 0.5;
  const lambda = 0.1;
  for (let it = 0; it < 50; it++) {
    let ga = -lambda * a, gb = -lambda * (b - 0.5), haa = lambda, hab = 0, hbb = lambda;
    for (const r of results) {
      const xi = x(r.outlook), p = sig(a + b * xi), y = r.won ? 1 : 0, w = p * (1 - p);
      ga += y - p; gb += (y - p) * xi;
      haa += w; hab += w * xi; hbb += w * xi * xi;
    }
    const det = haa * hbb - hab * hab;
    if (Math.abs(det) < 1e-12) break;
    const da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det;
    a += da; b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-8) break;
  }
  return { n, wins, a, b, ok: n >= MIN_RESULTS };
}

/** Win chance a calibrated log gives this Outlook, or null while the log is too small. */
export function winChance(cal: Calibration | null | undefined, outlook: number): number | null {
  return cal?.ok ? sig(cal.a + cal.b * x(outlook)) : null;
}
