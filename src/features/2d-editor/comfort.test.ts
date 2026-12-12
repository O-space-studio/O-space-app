// Run from the repo root:
// npm test -- comfort
import assert from "node:assert/strict";
import { AIRCON_C, OUTDOOR_C, type AirField } from "./airflow";
import { heatLevel, speedColour } from "./analysis";
import {
  COMFORT,
  PREVAILING_OUTDOOR_C,
  adaptiveUpperC,
  coolingEffect,
  feelsLike,
  standardEffectiveTemp,
} from "./comfort";

const near = (actual: number, expected: number, within: number, what: string) =>
  assert.ok(
    Math.abs(actual - expected) <= within,
    `${what}: ${actual}, expected ${expected}`,
  );

// pythermalcomfort's own examples (set_tmp, cooling_effect docstrings).
near(
  standardEffectiveTemp(25, 25, 0.1, 50, 1.2, 0.5, false),
  24.3,
  0.05,
  "SET at 25 °C, still air",
);
near(
  coolingEffect(25, 0.3, { met: 1.2, clo: 0.5, rh: 50 }),
  1.68,
  0.01,
  "cooling effect at 0.3 m/s",
);
// 77 °F, 1.64 ft/s, met 1, clo 0.6: 3.95 °F. The port gives 0.03 °C less;
// the docstring may predate a later change to the model (its sweating cap).
near(
  coolingEffect(25, 1.64 * 0.3048, { met: 1, clo: 0.6, rh: 50 }),
  3.95 / 1.8,
  0.05,
  "cooling effect at 0.5 m/s",
);

// Still air feels as warm as it is; moving air cooler, more so the faster.
assert.equal(feelsLike(30, 0), 30);
assert.equal(feelsLike(30, 0.05), 30);
const slow = feelsLike(30, 0.3);
const fast = feelsLike(30, 1);
assert.ok(slow < 30 && fast < slow, `${slow}, ${fast}`);
// The table agrees with working it out directly.
near(
  feelsLike(30, 1),
  30 - coolingEffect(30, 1),
  0.05,
  "table at 30 °C, 1 m/s",
);
near(
  feelsLike(27.5, 0.75),
  27.5 - coolingEffect(27.5, 0.75),
  0.1,
  "table between steps",
);

// Away from an aircon the air is taken as more humid; its table is its own.
near(
  feelsLike(30, 1, COMFORT.rhNoAircon),
  30 - coolingEffect(30, 1, { rh: COMFORT.rhNoAircon }),
  0.05,
  "table at 70 % humidity",
);

// The adaptive model (pythermalcomfort's adaptive_ashrae example): a 20 °C
// prevailing mean, still air, is comfortable up to 27.5 °C for 80 % of people.
near(adaptiveUpperC(25, 0.1, 20), 27.5, 1e-9, "adaptive upper limit");
// A breeze raises it 1.2, 1.8 or 2.2 °C at 0.6, 0.9 and 1.2 m/s, above 25 °C only.
near(
  adaptiveUpperC(30, 0.6, 20) - adaptiveUpperC(30, 0.5, 20),
  1.2,
  1e-9,
  "0.6 m/s",
);
near(
  adaptiveUpperC(30, 0.9, 20) - adaptiveUpperC(30, 0, 20),
  1.8,
  1e-9,
  "0.9 m/s",
);
near(
  adaptiveUpperC(30, 1.5, 20) - adaptiveUpperC(30, 0, 20),
  2.2,
  1e-9,
  "1.2 m/s",
);
assert.equal(adaptiveUpperC(24, 1.5, 20), adaptiveUpperC(24, 0, 20));
// Singapore: comfortable up to about 29.9 °C in still air.
near(adaptiveUpperC(32, 0, PREVAILING_OUTDOOR_C), 29.9, 0.05, "Singapore");

// The heatmap scale runs 0 to 1, and a breeze feels cooler than the air is.
const spot = (tempC: number, speed: number) =>
  ({
    temp: new Float32Array([tempC]),
    speed: new Float32Array([speed]),
    airconRoom: null,
  }) as unknown as AirField;
assert.equal(heatLevel(spot(AIRCON_C, 0), 0, "temp"), 0);
assert.equal(heatLevel(spot(OUTDOOR_C, 0), 0, "temp"), 1);
assert.equal(heatLevel(spot(10, 0), 0, "temp"), 0);
assert.equal(heatLevel(spot(45, 0), 0, "feels"), 1);
assert.ok(
  heatLevel(spot(30, 1), 0, "feels") < heatLevel(spot(30, 0), 0, "feels"),
);

console.log("comfort ok", {
  "32 °C at 0.5 m/s": feelsLike(32, 0.5).toFixed(1),
  "32 °C at 1 m/s": feelsLike(32, 1).toFixed(1),
  "25 °C at 1 m/s": feelsLike(25, 1).toFixed(1),
});

// Air speed's blues: pale when still, deep when fast, darker all the way.
{
  const light = (t: number) => speedColour(t).reduce((a, b) => a + b);
  assert.deepEqual(speedColour(0), [191, 219, 254]);
  assert.deepEqual(speedColour(1), [23, 37, 84]);
  for (let t = 0; t < 1; t += 0.05) assert.ok(light(t + 0.05) < light(t));
}
