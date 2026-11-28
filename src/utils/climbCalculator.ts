export interface ColReferencePro {
    tempsSecondes: number;
    coureur: string;
    annee: number | null;
}

export interface ColData {
    id: string;
    nom: string;
    massif: string;
    distanceKm: number;
    elevationM: number;
    penteMoyenne: number;
    altitudeSommet: number;
    referencePro: ColReferencePro;
}

export interface ClimbInput {
    distanceKm: number;
    elevationM: number;
    riderWeightKg: number;
    bikeWeightKg: number;
    powerWatts: number;
}

export interface ClimbResult {
    timeSeconds: number;
    formattedTime: string;
    avgSpeedKmh: number;
    vam: number;
    wattsPerKg: number;
}

export interface ProComparison {
    deltaSeconds: number;
    formattedDelta: string;
    isFasterThanPro: boolean;
    isEqualToPro: boolean;
    userProgressPct: number;
    userDistanceAtProFinishKm: number;
    remainingDistanceKm: number;
    leadDistanceKm: number;
}

export const PHYSICS_CONSTANTS = {
    GRAVITY: 9.81,
    DRIVETRAIN_EFFICIENCY: 0.97,
    ROLLING_RESISTANCE: 0.004,
    AIR_DENSITY_ALTITUDE: 1.15,
    CDA: 0.32,
} as const;

/**
 * Formats a duration in seconds as `XhYYmZZs` (if >= 1h) or `YYmZZs`.
 */
export function formatDuration(totalSeconds: number): string {
    const rounded = Math.max(0, Math.round(totalSeconds));
    const hours = Math.floor(rounded / 3600);
    const minutes = Math.floor((rounded % 3600) / 60);
    const seconds = rounded % 60;

    const mm = String(minutes).padStart(2, "0");
    const ss = String(seconds).padStart(2, "0");

    if (hours > 0) {
        return `${hours}h${mm}m${ss}s`;
    }
    return `${mm}m${ss}s`;
}

/**
 * Formats a signed time difference in seconds (e.g. `+26m37s`, `-01m12s`, `00m00s`).
 */
export function formatDelta(deltaSeconds: number): string {
    const rounded = Math.round(deltaSeconds);
    if (rounded === 0) return "00m00s";
    const sign = rounded > 0 ? "+" : "-";
    return `${sign}${formatDuration(Math.abs(rounded))}`;
}

/**
 * Solves `kAero * v^3 + fConst * v = wheelPower` for `v > 0` (m/s) via Newton-Raphson.
 * Because `f(v) = kAero * v^3 + fConst * v - wheelPower` is strictly increasing and convex
 * for `v > 0` with `f(0) = -wheelPower < 0`, iterating from an upper bound converges
 * monotonically and quadratically to the unique positive root.
 */
function solveSpeedMs(fConst: number, kAero: number, wheelPower: number): number {
    let v = fConst > 0 ? wheelPower / fConst : Math.cbrt(wheelPower / kAero);

    for (let i = 0; i < 64; i++) {
        const f = kAero * v * v * v + fConst * v - wheelPower;
        if (Math.abs(f) < 1e-11) break;
        const df = 3 * kAero * v * v + fConst;
        const nextV = v - f / df;
        if (Math.abs(nextV - v) < 1e-12) {
            v = nextV;
            break;
        }
        v = nextV > 0 ? nextV : v * 0.5;
    }

    return v;
}

/**
 * Pure physics model estimating cycling climb performance from power, mass, distance and elevation gain.
 */
export function calculateClimb({
    distanceKm,
    elevationM,
    riderWeightKg,
    bikeWeightKg,
    powerWatts,
}: ClimbInput): ClimbResult {
    if (distanceKm <= 0) throw new Error("distanceKm must be > 0");
    if (riderWeightKg <= 0) throw new Error("riderWeightKg must be > 0");
    if (bikeWeightKg < 0) throw new Error("bikeWeightKg must be >= 0");
    if (powerWatts <= 0) throw new Error("powerWatts must be > 0");

    const distanceM = distanceKm * 1000;
    const grade = elevationM / distanceM;
    const wheelPower = powerWatts * PHYSICS_CONSTANTS.DRIVETRAIN_EFFICIENCY;
    const totalMass = riderWeightKg + bikeWeightKg;

    const theta = Math.atan(grade);
    const fGrav = totalMass * PHYSICS_CONSTANTS.GRAVITY * Math.sin(theta);
    const fRoll =
        totalMass *
        PHYSICS_CONSTANTS.GRAVITY *
        Math.cos(theta) *
        PHYSICS_CONSTANTS.ROLLING_RESISTANCE;
    const fConst = fGrav + fRoll;
    const kAero = 0.5 * PHYSICS_CONSTANTS.AIR_DENSITY_ALTITUDE * PHYSICS_CONSTANTS.CDA;

    const speedMs = solveSpeedMs(fConst, kAero, wheelPower);
    const timeSeconds = distanceM / speedMs;
    const avgSpeedKmh = speedMs * 3.6;
    const vam = elevationM / (timeSeconds / 3600);
    const wattsPerKg = powerWatts / riderWeightKg;

    return {
        timeSeconds,
        formattedTime: formatDuration(timeSeconds),
        avgSpeedKmh,
        vam,
        wattsPerKg,
    };
}

/**
 * Computes comparison metrics between the user's estimated time and the pro reference time.
 */
export function calculateProComparison(
    userTimeSeconds: number,
    proTimeSeconds: number,
    distanceKm: number,
): ProComparison {
    const roundedUser = Math.round(userTimeSeconds);
    const deltaSeconds = roundedUser - proTimeSeconds;
    const isEqualToPro = deltaSeconds === 0;
    const isFasterThanPro = deltaSeconds < 0;

    // When the pro reaches the summit (at t = proTimeSeconds):
    const ratio = Math.min(1, Math.max(0, proTimeSeconds / userTimeSeconds));
    const userDistanceAtProFinishKm = distanceKm * ratio;
    const remainingDistanceKm = Math.max(0, distanceKm - userDistanceAtProFinishKm);

    // If user is faster, how far behind is the pro when the user reaches the summit:
    const leadDistanceKm = isFasterThanPro
        ? Math.max(0, distanceKm * (1 - userTimeSeconds / proTimeSeconds))
        : 0;

    return {
        deltaSeconds,
        formattedDelta: formatDelta(deltaSeconds),
        isFasterThanPro,
        isEqualToPro,
        userProgressPct: ratio * 100,
        userDistanceAtProFinishKm,
        remainingDistanceKm,
        leadDistanceKm,
    };
}

function formatColNameWithArticle(col: ColData): string {
    if (col.id === "alpe-dhuez") return `l'${col.nom}`;
    if (col.id === "hautacam") return col.nom;
    return `le ${col.nom}`;
}

function formatProReferenceForShare(coureur: string): string {
    const lower = coureur.toLowerCase();
    if (lower.startsWith("peloton ") || lower.startsWith("groupe ")) {
        return `le ${lower}`;
    }
    return coureur;
}

/**
 * Generates a ready-to-share French summary sentence for clipboard copy.
 */
export function buildShareText(
    col: ColData,
    result: ClimbResult,
    powerWatts: number,
): string {
    const comparison = calculateProComparison(
        result.timeSeconds,
        col.referencePro.tempsSecondes,
        col.distanceKm,
    );
    const colLabel = formatColNameWithArticle(col);
    const proLabel = formatProReferenceForShare(col.referencePro.coureur);
    const wkgFormatted = result.wattsPerKg.toFixed(2).replace(".", ",");
    const wattsRounded = Math.round(powerWatts);

    if (comparison.isEqualToPro) {
        return `Je monte ${colLabel} en ${result.formattedTime} à ${wattsRounded}W (${wkgFormatted} W/kg), exactement dans le temps de ${proLabel} !`;
    }

    const relation = comparison.isFasterThanPro ? "d'avance sur" : "sur";
    return `Je monte ${colLabel} en ${result.formattedTime} à ${wattsRounded}W (${wkgFormatted} W/kg), soit ${comparison.formattedDelta} ${relation} ${proLabel}`;
}
