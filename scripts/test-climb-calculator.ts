import assert from "node:assert/strict";
import colsData from "../src/data/cols.json";
import {
    PHYSICS_CONSTANTS,
    buildShareText,
    calculateClimb,
    calculateProComparison,
    formatDelta,
    formatDuration,
    type ColData,
} from "../src/utils/climbCalculator";

const cols = colsData as ColData[];

// 1. Validate cols dataset completeness
assert.equal(cols.length, 8, "Expected 8 legendary cols");
for (const col of cols) {
    assert.ok(col.id && col.nom && col.massif, `Missing metadata on ${col.id}`);
    assert.ok(col.distanceKm > 0, `Invalid distanceKm on ${col.id}`);
    assert.ok(col.elevationM > 0, `Invalid elevationM on ${col.id}`);
    assert.ok(col.penteMoyenne > 0, `Invalid penteMoyenne on ${col.id}`);
    assert.ok(col.altitudeSommet > 0, `Invalid altitudeSommet on ${col.id}`);
    assert.ok(col.referencePro.tempsSecondes > 0, `Invalid pro time on ${col.id}`);
}

const alpe = cols.find((c) => c.id === "alpe-dhuez");
assert.ok(alpe, "Alpe d'Huez should be present");

// 2. Verify power balance equation to high precision on all 8 cols
for (const col of cols) {
    const riderWeightKg = 72;
    const bikeWeightKg = 8.5;
    const powerWatts = 220;
    const res = calculateClimb({
        distanceKm: col.distanceKm,
        elevationM: col.elevationM,
        riderWeightKg,
        bikeWeightKg,
        powerWatts,
    });

    const v = res.avgSpeedKmh / 3.6;
    const grade = col.elevationM / (col.distanceKm * 1000);
    const theta = Math.atan(grade);
    const m = riderWeightKg + bikeWeightKg;
    const fGrav = m * PHYSICS_CONSTANTS.GRAVITY * Math.sin(theta);
    const fRoll =
        m * PHYSICS_CONSTANTS.GRAVITY * Math.cos(theta) * PHYSICS_CONSTANTS.ROLLING_RESISTANCE;
    const fAero = 0.5 * PHYSICS_CONSTANTS.AIR_DENSITY_ALTITUDE * PHYSICS_CONSTANTS.CDA * v * v;
    const reconstructedPower = (fGrav + fRoll + fAero) * v;
    const expectedWheelPower = powerWatts * PHYSICS_CONSTANTS.DRIVETRAIN_EFFICIENCY;

    assert.ok(
        Math.abs(reconstructedPower - expectedWheelPower) < 1e-8,
        `Power balance mismatch on ${col.id}: got ${reconstructedPower}, expected ${expectedWheelPower}`,
    );
}

// 3. Benchmark check: 65 kg rider + 7 kg bike at 400 W on Alpe d'Huez
const proLikeAlpe = calculateClimb({
    distanceKm: alpe.distanceKm,
    elevationM: alpe.elevationM,
    riderWeightKg: 65,
    bikeWeightKg: 7,
    powerWatts: 400,
});
assert.ok(
    proLikeAlpe.timeSeconds >= 37 * 60 && proLikeAlpe.timeSeconds <= 42 * 60,
    `Expected Alpe d'Huez (65+7 kg @ 400W) between 37 and 42 min, got ${proLikeAlpe.formattedTime}`,
);
assert.ok(
    Math.abs(proLikeAlpe.wattsPerKg - 400 / 65) < 1e-9,
    "wattsPerKg should equal powerWatts / riderWeightKg",
);

// 4. Default rider check: 72 kg + 8.5 kg @ 220 W on Alpe d'Huez
const defaultAlpe = calculateClimb({
    distanceKm: alpe.distanceKm,
    elevationM: alpe.elevationM,
    riderWeightKg: 72,
    bikeWeightKg: 8.5,
    powerWatts: 220,
});
assert.ok(defaultAlpe.timeSeconds > proLikeAlpe.timeSeconds, "Lower power must take longer");

// 5. Monotonicity: more power -> faster, more weight -> slower
const lighterAlpe = calculateClimb({
    distanceKm: alpe.distanceKm,
    elevationM: alpe.elevationM,
    riderWeightKg: 62,
    bikeWeightKg: 8.5,
    powerWatts: 220,
});
assert.ok(lighterAlpe.timeSeconds < defaultAlpe.timeSeconds, "Lighter rider must climb faster");

// 6. Duration & delta formatting
assert.equal(formatDuration(2255), "37m35s");
assert.equal(formatDuration(3900), "1h05m00s");
assert.equal(formatDuration(3600), "1h00m00s");
assert.equal(formatDuration(3599.6), "1h00m00s");
assert.equal(formatDelta(1597), "+26m37s");
assert.equal(formatDelta(-72), "-01m12s");
assert.equal(formatDelta(0), "00m00s");

// 7. Pro comparison & share text
const cmpSlower = calculateProComparison(
    defaultAlpe.timeSeconds,
    alpe.referencePro.tempsSecondes,
    alpe.distanceKm,
);
assert.equal(cmpSlower.isFasterThanPro, false);
assert.ok(cmpSlower.remainingDistanceKm > 0 && cmpSlower.remainingDistanceKm < alpe.distanceKm);
assert.ok(cmpSlower.userProgressPct > 0 && cmpSlower.userProgressPct < 100);

const share = buildShareText(alpe, defaultAlpe, 220);
assert.ok(share.includes("l'Alpe d'Huez"), `Unexpected share text: ${share}`);
assert.ok(share.includes("Marco Pantani"), `Unexpected share text: ${share}`);
assert.ok(share.includes("220W"), `Unexpected share text: ${share}`);

console.log("All climbCalculator tests passed!");
console.log(
    `  Alpe d'Huez (65 kg + 7 kg @ 400 W): ${proLikeAlpe.formattedTime} | ${proLikeAlpe.avgSpeedKmh.toFixed(1)} km/h | VAM ${Math.round(proLikeAlpe.vam)} m/h | ${proLikeAlpe.wattsPerKg.toFixed(2)} W/kg`,
);
console.log(
    `  Alpe d'Huez (72 kg + 8.5 kg @ 220 W): ${defaultAlpe.formattedTime} | ${defaultAlpe.avgSpeedKmh.toFixed(1)} km/h | VAM ${Math.round(defaultAlpe.vam)} m/h | ${defaultAlpe.wattsPerKg.toFixed(2)} W/kg`,
);
console.log(`  Share sample: ${share}`);
