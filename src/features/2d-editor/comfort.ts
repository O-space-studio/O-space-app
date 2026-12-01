/**
 * How warm the air feels, not how warm it is: moving air cools the skin, so a
 * fan's breeze feels a few degrees cooler than still air at the same
 * temperature. The "cooling effect" of ASHRAE 55 (elevated air speed): the
 * drop in temperature that, in still air, would feel the same as the breeze.
 * Feels like = air temperature − cooling effect.
 *
 * Both are worked out with the Standard Effective Temperature (SET), Gagge's
 * two-node model of the body, ported from pythermalcomfort
 * (models/two_nodes_gagge.py, set_tmp.py, cooling_effect.py), which follows
 * ASHRAE 55-2020 Appendix D:
 *
 *   MIT License
 *
 *   Copyright (c) 2019 Federico Tartarini
 *
 *   Permission is hereby granted, free of charge, to any person obtaining a
 *   copy of this software and associated documentation files (the
 *   "Software"), to deal in the Software without restriction, including
 *   without limitation the rights to use, copy, modify, merge, publish,
 *   distribute, sublicense, and/or sell copies of the Software, and to permit
 *   persons to whom the Software is furnished to do so, subject to the
 *   following conditions:
 *
 *   The above copyright notice and this permission notice (including the next
 *   paragraph) shall be included in all copies or substantial portions of the
 *   Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
 *   OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
 *   MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
 *   NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 *   DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
 *   OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
 *   USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

/**
 * Who's feeling it: someone sitting at home in light summer clothes, in
 * humid air: drier in a room with its aircon on, as an aircon dries the air
 * it cools. Radiant temperature is taken as the air's. Fixed, not settings.
 */
export const COMFORT = {
  /** Seated, light activity (reading, typing), met. */
  met: 1.1,
  /** Shorts or a skirt and a short-sleeved top, clo. */
  clo: 0.5,
  /** Relative humidity in a room with its aircon on, %. */
  rhAircon: 60,
  /** Relative humidity anywhere else, %. */
  rhNoAircon: 70,
} as const;

/** Below this the air counts as still: no cooling effect. */
const STILL_MS = 0.1;
/** The model is fitted up to this air speed; faster counts as this. */
const MAX_MS = 2;

/** Saturation vapour pressure of water, torr. */
const pSatTorr = (t: number) => Math.exp(18.6686 - 4030.183 / (t + 235.0));

/**
 * Standard Effective Temperature, °C, standing, at sea level. `forCooling`
 * leaves out the extra convection from moving about (met > 0.85), as the
 * cooling effect's SET does. NaN if the clothing temperature won't converge.
 */
export function standardEffectiveTemp(
  tdb: number,
  tr: number,
  v: number,
  rh: number,
  met: number,
  clo: number,
  forCooling = true,
): number {
  const wme = 0;
  const bodySurfaceArea = 1.8258;
  const vaporPressure = (rh * pSatTorr(tdb)) / 100;
  const airSpeed = Math.max(v, 0.1);
  const kClo = 0.25;
  const bodyWeight = 70;
  const metFactor = 58.2;
  const sbc = 0.000000056697;
  const cSw = 170;
  const cDil = 120;
  const cStr = 0.5;
  const tSkinNeutral = 33.7;
  const tCoreNeutral = 36.8;
  let alfa = 0.1;
  const tBodyNeutral = alfa * tSkinNeutral + (1 - alfa) * tCoreNeutral;
  const bloodFlowNeutral = 6.3;

  let tSkin = tSkinNeutral;
  let tCore = tCoreNeutral;
  let mBl = bloodFlowNeutral;
  let eSkin = 0.1 * met;
  let qSensible = 0;
  let w = 0;
  let eRsw = 0;
  let eDiff = 0;
  let eMax = 0;

  const pressureAtm = 1;
  const rClo = 0.155 * clo;
  const fACl = 1.0 + 0.15 * clo;
  const lr = 2.2 / pressureAtm;
  const rm = (met - wme) * metFactor;
  let m = met * metFactor;
  const iCl = clo > 0 ? 0.45 : 1.0;
  const wMax =
    clo > 0
      ? 0.59 * Math.pow(airSpeed, -0.08)
      : 0.38 * Math.pow(airSpeed, -0.29);

  let hCc = 3.0 * Math.pow(pressureAtm, 0.53);
  const hFc = 8.600001 * Math.pow(airSpeed * pressureAtm, 0.53);
  hCc = Math.max(hCc, hFc);
  if (!forCooling && met > 0.85) {
    hCc = Math.max(hCc, 5.66 * Math.pow(met - 0.85, 0.39));
  }

  let hR = 4.7;
  let hT = hR + hCc;
  let rA = 1.0 / (fACl * hT);
  let tOp = (hR * tr + hCc * tdb) / hT;
  let tBody = alfa * tSkin + (1 - alfa) * tCore;
  const qRes = 0.0023 * m * (44.0 - vaporPressure);
  const cRes = 0.0014 * m * (34.0 - tdb);

  for (let minute = 2; minute <= 60; minute++) {
    // The clothing's outer surface temperature.
    let tCl = (rA * tSkin + rClo * tOp) / (rA + rClo);
    for (let it = 0; ; it++) {
      if (it > 150) return NaN;
      hR = 4.0 * 0.95 * sbc * Math.pow((tCl + tr) / 2.0 + 273.15, 3.0) * 0.73;
      hT = hR + hCc;
      rA = 1.0 / (fACl * hT);
      tOp = (hR * tr + hCc * tdb) / hT;
      const next = (rA * tSkin + rClo * tOp) / (rA + rClo);
      const converged = Math.abs(next - tCl) <= 0.01;
      tCl = next;
      if (converged) break;
    }

    qSensible = (tSkin - tOp) / (rA + rClo);
    const hfCs = (tCore - tSkin) * (5.28 + 1.163 * mBl);
    const sCore = m - hfCs - qRes - cRes - wme;
    const sSkin = hfCs - qSensible - eSkin;
    const tcSk = 0.97 * alfa * bodyWeight;
    const tcCr = 0.97 * (1 - alfa) * bodyWeight;
    tSkin += (sSkin * bodySurfaceArea) / (tcSk * 60.0);
    tCore += (sCore * bodySurfaceArea) / (tcCr * 60.0);
    tBody = alfa * tSkin + (1 - alfa) * tCore;
    const skSig = tSkin - tSkinNeutral;
    const warmSk = Math.max(skSig, 0);
    const colds = Math.max(-skSig, 0);
    const cRegSig = tCore - tCoreNeutral;
    const cWarm = Math.max(cRegSig, 0);
    const cCold = Math.max(-cRegSig, 0);
    const warmB = Math.max(tBody - tBodyNeutral, 0);
    mBl = (bloodFlowNeutral + cDil * cWarm) / (1 + cStr * colds);
    mBl = Math.max(Math.min(mBl, 90), 0.5);
    let mRsw = cSw * warmB * Math.exp(warmSk / 10.7);
    mRsw = Math.min(mRsw, 500);
    eRsw = 0.68 * mRsw;
    const rEa = 1.0 / (lr * fACl * hCc);
    const rEcl = rClo / (lr * iCl);
    eMax = (pSatTorr(tSkin) - vaporPressure) / (rEa + rEcl);
    if (eMax === 0) eMax = 0.001;
    let pRsw = eRsw / eMax;
    w = 0.06 + 0.94 * pRsw;
    eDiff = w * eMax - eRsw;
    if (w > wMax) {
      w = wMax;
      pRsw = (wMax - 0.06) / 0.94;
      eRsw = pRsw * eMax;
      eDiff = 0.06 * (1.0 - pRsw) * eMax;
    }
    if (eMax < 0) {
      eDiff = 0;
      eRsw = 0;
      w = wMax;
    }
    eSkin = eRsw + eDiff;
    m = rm + 19.4 * colds * cCold;
    alfa = 0.0417737 + 0.7451833 / (mBl + 0.585417);
  }

  const qSkin = qSensible + eSkin;
  const pSSk = pSatTorr(tSkin);

  // The standard environment.
  const hRS = hR;
  let hCS = 3.0 * Math.pow(pressureAtm, 0.53);
  if (!forCooling && met > 0.85) {
    hCS = Math.max(hCS, 5.66 * Math.pow(met - 0.85, 0.39));
  }
  hCS = Math.max(hCS, 3.0);
  const hTS = hCS + hRS;
  const rCloS = 1.52 / (met - wme / metFactor + 0.6944) - 0.1835;
  const rClS = 0.155 * rCloS;
  const fAClS = 1.0 + kClo * rCloS;
  const fClS = 1.0 / (1.0 + 0.155 * fAClS * hTS * rCloS);
  const iMS = 0.45;
  const iClS = (((iMS * hCS) / hTS) * (1 - fClS)) / (hCS / hTS - fClS * iMS);
  const rAS = 1.0 / (fAClS * hTS);
  const rEaS = 1.0 / (lr * fAClS * hCS);
  const rEclS = rClS / (lr * iClS);
  const hDS = 1.0 / (rAS + rClS);
  const hES = 1.0 / (rEaS + rEclS);

  // The SET: the standard environment that loses the same heat, by secant steps.
  const delta = 0.0001;
  const err = (set: number) =>
    qSkin - hDS * (tSkin - set) - w * hES * (pSSk - 0.5 * pSatTorr(set));
  let set = Math.round((tSkin - qSkin / hDS) * 100) / 100;
  for (let it = 0; it < 100; it++) {
    const e1 = err(set);
    const next = set - (delta * e1) / (err(set + delta) - e1);
    const dx = next - set;
    set = next;
    if (Math.abs(dx) <= 0.01) break;
  }
  return set;
}

/**
 * The cooling effect of air moving at `v` m/s, °C: how much cooler still air
 * would have to be to feel the same. 0 in still air.
 */
export function coolingEffect(
  tdb: number,
  v: number,
  {
    met = COMFORT.met,
    clo = COMFORT.clo,
    rh = COMFORT.rhAircon,
  }: { met?: number; clo?: number; rh?: number } = {},
): number {
  if (v <= STILL_MS) return 0;
  const target = standardEffectiveTemp(tdb, tdb, v, rh, met, clo);
  const gap = (x: number) =>
    standardEffectiveTemp(tdb - x, tdb - x, STILL_MS, rh, met, clo) - target;
  // Bisection on [0, 40] °C: still air is warmer at 0, colder by 40.
  let lo = 0;
  let hi = 40;
  if (!(gap(lo) > 0 && gap(hi) < 0)) return 0;
  while (hi - lo > 1e-3) {
    const mid = (lo + hi) / 2;
    if (gap(mid) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** The table's air temperatures, °C, and speeds, m/s, a step apart. */
const T0 = 18;
const T1 = 36;
const V_STEP = 0.1;
const tables = new Map<number, Float32Array>();

/** Cooling effects at humidity `rh` on a grid, worked out once (a few ms). */
function coolingTable(rh: number) {
  const known = tables.get(rh);
  if (known) return known;
  const nt = T1 - T0 + 1;
  const nv = Math.round(MAX_MS / V_STEP) + 1;
  const table = new Float32Array(nt * nv);
  for (let i = 0; i < nt; i++) {
    for (let j = 0; j < nv; j++) {
      table[i * nv + j] = coolingEffect(T0 + i, j * V_STEP, { rh });
    }
  }
  tables.set(rh, table);
  return table;
}

/**
 * How warm air at `tempC` moving at `speedMs` feels to someone sitting in
 * it, at humidity `rh`, °C. From a table of `coolingEffect`, so it's cheap
 * per cell.
 */
export function feelsLike(
  tempC: number,
  speedMs: number,
  rh: number = COMFORT.rhAircon,
) {
  const t = coolingTable(rh);
  const nv = Math.round(MAX_MS / V_STEP) + 1;
  const x = Math.min(Math.max(tempC, T0), T1) - T0;
  const y = Math.min(Math.max(speedMs, 0), MAX_MS) / V_STEP;
  const i = Math.min(Math.floor(x), T1 - T0 - 1);
  const j = Math.min(Math.floor(y), nv - 2);
  const a = x - i;
  const b = y - j;
  const k = i * nv + j;
  const ce =
    (1 - a) * ((1 - b) * t[k] + b * t[k + 1]) +
    a * ((1 - b) * t[k + nv] + b * t[k + nv + 1]);
  return tempC - ce;
}

/**
 * The prevailing mean outdoor temperature the adaptive model is set for,
 * °C: Singapore's 1991–2020 annual mean (Changi). Fixed, not a setting.
 */
export const PREVAILING_OUTDOOR_C = 27.8;

/**
 * ASHRAE 55's adaptive comfort model, for rooms cooled only by opening up
 * and moving air (no aircon on): the warmest it can be and still suit 80 %
 * of people, °C, with air moving at `speedMs`. From pythermalcomfort's
 * adaptive_ashrae (MIT, notice above). Radiant temperature is taken as the
 * air's, so the operative temperature is the air temperature.
 */
export function adaptiveUpperC(
  airC: number,
  speedMs: number,
  prevailingC: number = PREVAILING_OUTDOOR_C,
) {
  const comfort = 0.31 * prevailingC + 17.8;
  // Moving air raises the upper limit, above 25 °C only.
  const breeze =
    airC < 25
      ? 0
      : speedMs >= 1.2
        ? 2.2
        : speedMs >= 0.9
          ? 1.8
          : speedMs >= 0.6
            ? 1.2
            : 0;
  return comfort + 3.5 + breeze;
}
