import * as THREE from 'three';
import { TOOLS } from '../tools/tools.js';
import { fbm, ridgedNoise, hash } from './noise.js';
import { computeNaturalSnow } from './snowMath.js';

const DEEP_WATER = new THREE.Color(0x0a2a4a);
const SHALLOW = new THREE.Color(0x1a6e8e);
const SAND = new THREE.Color(0xc2b280);
const GRASS_LOW = new THREE.Color(0x4a7c3f);
const GRASS_HIGH = new THREE.Color(0x2d5a27);
const ALPINE_MEADOW = new THREE.Color(0x6b7f4a);
const ROCK = new THREE.Color(0x6b6b6b);
const ROCK_DARK = new THREE.Color(0x4a4a4a);
const SNOW_SUNLIT = new THREE.Color(0xffffff); // Pure radiant brilliant white
const SNOW_MID = new THREE.Color(0xf5f9fe);    // Bright crisp snow white
const SNOW_SHADOW = new THREE.Color(0xdce9f5); // Soft clean light powder blue
const SNOW_DEEP_SHADOW = new THREE.Color(0xb5d2ee); // Crisp alpine sky blue shadow
const LUSH_GRASS = new THREE.Color(0x2d5a27);

let size = 200;
let resolution = 256;
let heightmap = null;
let snowmap = null;
let grassmap = null;
let currentSeaLevel = 0;
let currentSnowPack = 80;

const _tmpBase = new THREE.Color();
const _tmpResult = new THREE.Color();
const _tmpSnow = new THREE.Color();

function _colorForHeight(h, seaLevel, steepness = 0, snowAmount = 0, curvature = 0, grassAmount = 0, wx = 0, wz = 0) {
  const base = _tmpBase;
  const result = _tmpResult;
  
  if (h < seaLevel - 4) {
    base.copy(DEEP_WATER);
  } else if (h < seaLevel - 1) {
    base.lerpColors(DEEP_WATER, SHALLOW, (h - (seaLevel - 4)) / 3);
  } else if (h < seaLevel + 0.5) {
    // Beach: transition from shallow water to sand
    base.lerpColors(SHALLOW, SAND, (h - (seaLevel - 1)) / 1.5);
  } else if (h < seaLevel + 2.5) {
    // Beach: transition from sand to low grass
    base.lerpColors(SAND, GRASS_LOW, (h - (seaLevel + 0.5)) / 2.0);
  } else if (h < seaLevel + 18) {
    base.lerpColors(GRASS_LOW, GRASS_HIGH, (h - (seaLevel + 2.5)) / 15.5);
  } else if (h < seaLevel + 28) {
    base.lerpColors(GRASS_HIGH, ALPINE_MEADOW, (h - (seaLevel + 18)) / 10);
  } else if (h < seaLevel + 37) {
    base.lerpColors(ALPINE_MEADOW, ROCK, (h - (seaLevel + 28)) / 9);
  } else if (h < seaLevel + 57) {
    base.lerpColors(ROCK, ROCK_DARK, (h - (seaLevel + 37)) / 20);
  } else {
    base.copy(ROCK_DARK);
  }

  if (h > seaLevel + 0.5 && steepness > 0.6) {
    const steepFactor = Math.min((steepness - 0.6) / 0.5, 1.0);
    result.lerpColors(base, ROCK, steepFactor);
    base.copy(result);
  }

  if (grassAmount > 0.02) {
    const lushFactor = Math.min(grassAmount, 1.0);
    result.lerpColors(base, LUSH_GRASS, lushFactor);
    base.copy(result);
  }

  // Geological rock strata banding & concave crevice AO on exposed rock and alpine ground
  if (h > seaLevel + 1.5 && (steepness > 0.55 || h > seaLevel + 28)) {
    const strataNoise = fbm(wx * 0.025, wz * 0.025, 2, 2.0, 0.5);
    const strata = Math.sin(h * 0.32 + strataNoise * 3.8);
    base.multiplyScalar(1.0 + strata * 0.11);
  }
  if (h > seaLevel + 0.5 && curvature > 0.02) {
    const ao = 1.0 - Math.min(0.24, curvature * 0.13);
    base.multiplyScalar(ao);
  }

  const naturalSnow = computeNaturalSnow(h, seaLevel, currentSnowPack, steepness, curvature);
  const totalSnow = Math.max(snowAmount, naturalSnow);

  if (totalSnow > 0.05) {
    // Grand Mountain Adventure style volumetric snow shading:
    // Blend warm rosy sunlit tops -> soft lavender midtones -> rich periwinkle-violet shadows in couloirs and dips
    const shadowFactor = Math.min(1.0, Math.max(0, steepness * 0.7 - curvature * 1.8));
    if (shadowFactor > 0.4) {
      _tmpSnow.lerpColors(SNOW_SHADOW, SNOW_DEEP_SHADOW, (shadowFactor - 0.4) / 0.6);
    } else if (shadowFactor > 0.15) {
      _tmpSnow.lerpColors(SNOW_MID, SNOW_SHADOW, (shadowFactor - 0.15) / 0.25);
    } else {
      _tmpSnow.lerpColors(SNOW_SUNLIT, SNOW_MID, shadowFactor / 0.15);
    }

    result.lerpColors(base, _tmpSnow, Math.min(totalSnow, 1.0));
    return result;
  }

  return base;
}

// ---- Noise utilities moved to noise.js ----

// Smooth pass to remove high-frequency vertex jaggedness while preserving macro mountain forms
function _smoothHeightmap(passes = 2, strength = 0.45) {
  const res = resolution;
  for (let p = 0; p < passes; p++) {
    const copy = new Float32Array(heightmap);
    for (let gz = 0; gz < res; gz++) {
      for (let gx = 0; gx < res; gx++) {
        const i = gz * res + gx;
        let sum = 0;
        let count = 0;
        for (let dz = -1; dz <= 1; dz++) {
          const nz = gz + dz;
          if (nz < 0 || nz >= res) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = gx + dx;
            if (nx < 0 || nx >= res) continue;
            sum += copy[nz * res + nx];
            count++;
          }
        }
        const avg = sum / count;
        heightmap[i] += (avg - heightmap[i]) * strength;
      }
    }
  }
}

function _generateInitialTerrain(seedOffset = 0) {
  const res = resolution;

  // Random seed offsets so each map is unique
  const seed = seedOffset || Math.random() * 1000;
  const seedX = seed;
  const seedZ = seed * 1.37;
  const seedWarp = seed * 0.81;

  // Choose a random diagonal direction for the mountain range
  const isDiagonalA = Math.random() > 0.5;
  const spineThickness = 0.35 + Math.random() * 0.1;

  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      const nx = x / res;
      const nz = z / res;

      // ---- Domain warping for organic distortion ----
      const warpScale = 3.0;
      const warpStrength = 0.15;
      const warpX = fbm((nx + seedWarp) * warpScale, (nz + seedWarp) * warpScale, 3, 2.0, 0.5);
      const warpZ = fbm((nx + seedWarp + 100) * warpScale, (nz + seedWarp + 100) * warpScale, 3, 2.0, 0.5);
      const wnx = nx + warpX * warpStrength;
      const wnz = nz + warpZ * warpStrength;

      // ---- Continuous Mountain Spine ----
      // Warp the distance calculation so the mountain range snakes naturally
      const spineWarp = fbm(wnx * 2.0, wnz * 2.0, 4, 2.0, 0.5) * 0.3;
      
      let spineDist = 0;
      if (isDiagonalA) {
        spineDist = Math.abs(nx - nz + spineWarp) / Math.SQRT2;
      } else {
        spineDist = Math.abs(nx + nz - 1 + spineWarp) / Math.SQRT2;
      }
      
      // Smooth falloff from the spine (1 at center, 0 at edges)
      const falloff = Math.max(0, 1 - spineDist / spineThickness);
      
      // Modulate the spine height with noise to create distinct peaks and passes along the range
      const peakNoise = fbm((wnx + seedX) * 2.5, (wnz + seedZ) * 2.5, 3, 2.0, 0.5);
      const envelope = falloff * falloff * (3 - 2 * falloff) * (0.5 + peakNoise * 0.5);

      // ---- Layered noise ----
      const baseScale = 3.0;
      const base = fbm((wnx + seedX) * baseScale, (wnz + seedZ) * baseScale, 5, 2.0, 0.47);

      const ridgeScale = 3.4;
      const ridged = ridgedNoise((wnx + seedX) * ridgeScale, (wnz + seedZ) * ridgeScale, 5, 2.1, 0.47);

      const detailScale = 9.0;
      const detail = fbm((wnx + seedX) * detailScale, (wnz + seedZ) * detailScale, 3, 2.0, 0.42);

      const ridgeBlend = envelope * 0.7 + 0.3;
      const mainNoise = base * (1 - ridgeBlend) + ridged * ridgeBlend;

      // Base terrain: rolling foothill valleys
      const baseTerrainHeight = (base + 0.32) * 95.0;
      
      // Scale height: tall alpine peaks with dramatic 3,000+ ft relief
      const mountainHeight = (mainNoise * 270.0 + detail * 20.0);

      // Combine base terrain with mountain spine
      heightmap[z * res + x] = baseTerrainHeight + mountainHeight * falloff;
      
      // ---- Edge falloff ---- 
      // Smooth terrain to zero at map boundaries
      const edgeX = 1 - Math.pow(2 * nx - 1, 6);
      const edgeZ = 1 - Math.pow(2 * nz - 1, 6);
      heightmap[z * res + x] *= Math.min(edgeX, edgeZ);
    }
  }
  _smoothHeightmap(1, 0.35);
}

// Preset: Giant Peaks (towering horn peaks, razor-sharp aretes, massive vertical relief)
function _generateGiantPeaks(seed = Math.random() * 1000) {
  const res = resolution;
  const sX = seed * 0.73;
  const sZ = seed * 1.37;
  const sWarp = seed * 0.91;

  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      const nx = x / res;
      const nz = z / res;

      // Multi-octave domain warping
      const wX = fbm((nx + sWarp) * 2.8, (nz + sWarp) * 2.8, 3, 2.0, 0.45) * 0.18;
      const wZ = fbm((nx + sWarp + 120) * 2.8, (nz + sWarp + 120) * 2.8, 3, 2.0, 0.45) * 0.18;
      const wnx = nx + wX;
      const wnz = nz + wZ;

      const cx = (wnx - 0.5) * 2;
      const cz = (wnz - 0.5) * 2;
      const centerDist = Math.sqrt(cx * cx + cz * cz);
      const massifFalloff = Math.max(0, 1 - centerDist * 0.72);

      // Sculpted ridges with skiable couloir chutes and snow-filled high bowls
      const ridge1 = ridgedNoise((wnx + sX) * 2.4, (wnz + sZ) * 2.4, 5, 2.05, 0.49);
      const ridge2 = ridgedNoise((wnx + sX + 45) * 4.3, (wnz + sZ + 45) * 4.3, 4, 2.0, 0.47);
      const baseFbm = fbm((wnx + sX) * 2.5, (wnz + sZ) * 2.5, 4, 2.0, 0.46);
      const snowBowl = Math.max(0, fbm((wnx + sX + 18) * 1.9, (wnz + sZ + 18) * 1.9, 3, 2.0, 0.42)) * 55.0;
      const fineRock = fbm((wnx + sX) * 10.0, (wnz + sZ) * 10.0, 3, 2.0, 0.42);

      // Balanced horn peaks (5,500-6,800ft) with smooth summit shoulders and skiable chutes
      const peakHeights = Math.pow(ridge1, 1.12) * 440.0 + Math.pow(ridge2, 1.35) * 110.0;
      const valleys = (baseFbm + 0.35) * 82.0 + snowBowl + fineRock * 17.0;

      const totalH = 12.0 + (peakHeights + valleys) * (0.35 + massifFalloff * 0.65);

      const edge = Math.min(1 - Math.pow(2 * nx - 1, 6), 1 - Math.pow(2 * nz - 1, 6));
      heightmap[z * res + x] = Math.max(0, totalH * edge);
    }
  }
  _smoothHeightmap(1, 0.35);
}

// Cellular overlapping horizontal mushroom-pillow lobe helper for stepped freeski pillow lines.
// Supports optional contour-tangent elongation (tx, tz) so pillows stretch horizontally across slopes
// with generous overlap (radius ~0.92) to avoid trapping skiers in deep low gaps between pillows.
function _pillowLobe(px, py, radius = 0.92, tx = 1, tz = 0, aniso = 0) {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  let maxPillow = 0;

  // Compress distance along contour tangent (tx, tz) -> stretches pillow horizontally along slope
  const invLong = 1.0 / (1.0 + aniso * 0.80); // e.g. 1 / 1.80 = 0.556 (1.8x wider horizontally)
  const invShort = 1.0 + aniso * 0.25;       // slightly crisper drop-off down the fall line

  const range = aniso > 0.01 ? 2 : 1;
  for (let dy = -range; dy <= range; dy++) {
    for (let dx = -range; dx <= range; dx++) {
      const cx = ix + dx;
      const cy = iy + dy;
      const jx = 0.16 + hash(cx * 17 + 3, cy * 31 + 7) * 0.68;
      const jy = 0.16 + hash(cx * 53 + 11, cy * 19 + 23) * 0.68;
      const vx = px - (cx + jx);
      const vy = py - (cy + jy);

      let dist;
      if (aniso > 0.01) {
        const along = (vx * tx + vy * tz) * invLong;
        const across = (-vx * tz + vy * tx) * invShort;
        dist = Math.hypot(along, across);
      } else {
        dist = Math.hypot(vx, vy);
      }

      const r = Math.max(0, 1.0 - dist / radius);
      if (r > 0) {
        // Pronounced flat-to-drop pillow: broad rounded snow cushion on top, steep drop around outer rim
        const t = Math.min(1.0, r / 0.72);
        const lipDrop = t * t * (3.0 - 2.0 * t);
        const softCrown = 1.0 - Math.pow(1.0 - r, 1.8);
        const dome = lipDrop * 0.78 + softCrown * 0.22;
        const cellHash = hash(cx * 97 + 5, cy * 61 + 13);
        const h = dome * (0.72 + cellHash * 0.44);
        if (h > maxPillow) maxPillow = h;
      }
    }
  }

  return maxPillow;
}

// Preset: Pillows (tall central mountain built of tight horizontal snow pillows + flat lift-base perimeter)
function _generatePillows(seed = Math.random() * 1000) {
  const res = resolution;
  const sX = seed * 0.81;
  const sZ = seed * 1.19;

  // Pass 1: Compute tall centered radial mountain massif + flat perimeter apron for lifts
  const macroMap = new Float32Array(res * res);
  const maskMap = new Float32Array(res * res);
  const wnxMap = new Float32Array(res * res);
  const wnzMap = new Float32Array(res * res);

  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      const nx = x / res;
      const nz = z / res;

      const wX = fbm((nx + seed) * 2.2, (nz + seed) * 2.2, 3, 2.0, 0.42) * 0.075;
      const wZ = fbm((nx + seed + 77) * 2.2, (nz + seed + 77) * 2.2, 3, 2.0, 0.42) * 0.075;
      const wnx = nx + wX;
      const wnz = nz + wZ;
      const i = z * res + x;
      wnxMap[i] = wnx;
      wnzMap[i] = wnz;

      // Slim ground-level perimeter ring (~16-24 world units around edges) just wide enough for lift bases
      const boxDist = Math.max(Math.abs(nx - 0.5), Math.abs(nz - 0.5)) * 2.0; // 0..1
      const boxGuard = Math.max(0, Math.min(1, (0.93 - boxDist) / 0.11));
      const boxSmooth = boxGuard * boxGuard * (3.0 - 2.0 * boxGuard);

      const dxC = (wnx - 0.5) * 2.0;
      const dzC = (wnz - 0.5) * 2.0;
      const distC = Math.hypot(dxC, dzC);
      const rawCone = Math.max(0, 1.0 - distC / 0.90);
      const coneEnv = rawCone * boxSmooth;
      const smoothCone = coneEnv * coneEnv * (3.0 - 2.0 * coneEnv);
      const radialSlope = coneEnv * 0.45 + smoothCone * 0.55;
      maskMap[i] = coneEnv;

      // Radiating mountain spines & gentle organic variation confined inside the central massif
      const ridgeSpines = ridgedNoise((wnx + sX) * 2.4, (wnz + sZ) * 2.4, 3, 2.0, 0.44);
      const slopeFbm = fbm((wnx + sX + 33) * 2.2, (wnz + sZ + 33) * 2.2, 3, 2.0, 0.42);
      const baseGround = 4.5;
      macroMap[i] =
        baseGround +
        radialSlope * 255.0 +
        Math.pow(ridgeSpines, 1.15) * 72.0 * smoothCone +
        (slopeFbm + 0.35) * 24.0 * smoothCone;
    }
  }

  // Pass 2: Build tight horizontal contour shelves + close-packed horizontal pillows on all 360° slopes
  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      const i = z * res + x;
      const nx = x / res;
      const nz = z / res;
      const wnx = wnxMap[i];
      const wnz = wnzMap[i];
      const baseH = macroMap[i];
      const coneEnv = maskMap[i];

      // Smooth macro gradient across +/-3 cells to orient horizontal pillows along contours
      const xL = Math.max(0, x - 3);
      const xR = Math.min(res - 1, x + 3);
      const zU = Math.max(0, z - 3);
      const zD = Math.min(res - 1, z + 3);
      const gx = macroMap[z * res + xR] - macroMap[z * res + xL];
      const gz = macroMap[zD * res + x] - macroMap[zU * res + x];
      const gradMag = Math.hypot(gx, gz);

      const tx = gradMag > 0.001 ? (-gz / gradMag) : 1;
      const tz = gradMag > 0.001 ? (gx / gradMag) : 0;
      const aniso = Math.min(1.0, gradMag / 12.0);

      // Bold flat-to-drop rounded shelf staircase cascading down all sides of the central peak
      const shelfPeriod = 20.0;
      const shelfWarp = fbm((wnx + sX + 51) * 2.6, (wnz + sZ + 51) * 2.6, 2, 2.0, 0.4) * 0.35;
      const phase = baseH / shelfPeriod + shelfWarp;
      const pFrac = phase - Math.floor(phase);
      const shelfCurve = pFrac < 0.30
        ? (0.5 - 0.5 * Math.cos(Math.PI * (pFrac / 0.30))) * 0.88
        : 0.88 + ((pFrac - 0.30) / 0.70) * 0.12;
      const terracedH = (Math.floor(phase) + shelfCurve - shelfWarp) * shelfPeriod;
      const shelfWeight = Math.min(1.0, coneEnv * 2.2);
      const shapedMacroH = baseH * (1.0 - 0.86 * shelfWeight) + terracedH * (0.86 * shelfWeight);

      // Fade pillows cleanly to 0 at the base apron so the lift perimeter stays flat and clean
      const peakWeight = Math.min(1.0, coneEnv * 1.9) * (0.45 + 0.85 * coneEnv);

      // Pronounced, sculptural overlapping horizontal pillows with distinct rounded drops between cushions
      const pMega = _pillowLobe((wnx + sX * 0.09) * 8.8, (wnz + sZ * 0.09) * 8.8, 0.74, tx, tz, aniso * 0.9);
      const pBig  = _pillowLobe((wnx + sX * 0.17 + 4.2) * 14.5, (wnz + sZ * 0.17 + 7.8) * 14.5, 0.72, tx, tz, aniso);
      const pMed  = _pillowLobe((wnx + sX * 0.29 + 11.4) * 23.0, (wnz + sZ * 0.29 + 3.6) * 23.0, 0.70, tx, tz, aniso * 0.85);

      const lineMask = ridgedNoise((wnx + sX + 12) * 3.8, (wnz + sZ + 12) * 3.8, 3, 2.0, 0.45);
      const pillowMass = pMega * 40.0 + pBig * 30.0 + pMed * (9.0 + 6.0 * lineMask);

      const totalH = shapedMacroH + pillowMass * peakWeight;

      // Keep perimeter belt solid at ground level (~4.5), tapering only at absolute map edge pixels
      const edge = Math.min(1 - Math.pow(2 * nx - 1, 16), 1 - Math.pow(2 * nz - 1, 16));
      heightmap[i] = Math.max(0, totalH * edge);
    }
  }
  _smoothHeightmap(1, 0.14);

  // Blanket pillows, peak, and flat lift perimeter in crisp snow with rare subtle rock hints on sheer drops
  const spacing = size / (res - 1);
  const invSpacing2 = 1 / (2 * spacing);
  for (let gz = 0; gz < res; gz++) {
    for (let gx = 0; gx < res; gx++) {
      const i = gz * res + gx;
      const h = heightmap[i];
      const hL = gx > 0 ? heightmap[gz * res + (gx - 1)] : h;
      const hR = gx < res - 1 ? heightmap[gz * res + (gx + 1)] : h;
      const hU = gz > 0 ? heightmap[(gz - 1) * res + gx] : h;
      const hD = gz < res - 1 ? heightmap[(gz + 1) * res + gx] : h;
      const gradX = (hR - hL) * invSpacing2;
      const gradZ = (hD - hU) * invSpacing2;
      const steepness = Math.sqrt(gradX * gradX + gradZ * gradZ);

      const valleyCover = Math.min(1.0, Math.max(0, (h - 1.5) / 3.0));
      // Only let a very faint touch of rock show on extreme vertical drops (> 3.6 slope)
      const extremeDrop = Math.min(1.0, Math.max(0, (steepness - 3.6) / 1.8));
      snowmap[i] = valleyCover * (1.0 - extremeDrop * 0.25);
    }
  }
}

// Preset: Islands (volcanic archipelago with sandy coastlines and ocean perimeter)
function _generateIslands(seed = Math.random() * 1000) {
  const res = resolution;
  const sX = seed * 0.67;
  const sZ = seed * 1.45;

  // Island cluster: central volcanic peak (up to ~3,200ft) + tall satellite islets
  const islands = [
    { cx: 0.48, cz: 0.48, r: 0.36, height: 265.0, volcanic: true },
    { cx: 0.24, cz: 0.28, r: 0.20, height: 140.0, volcanic: false },
    { cx: 0.74, cz: 0.70, r: 0.23, height: 175.0, volcanic: false },
    { cx: 0.26, cz: 0.74, r: 0.18, height: 115.0, volcanic: false }
  ];

  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      const nx = x / res;
      const nz = z / res;

      const wX = fbm((nx + seed) * 3.5, (nz + seed) * 3.5, 3, 2.0, 0.5) * 0.14;
      const wZ = fbm((nx + seed + 90) * 3.5, (nz + seed + 90) * 3.5, 3, 2.0, 0.5) * 0.14;
      const wnx = nx + wX;
      const wnz = nz + wZ;

      let maxLand = -14.0; // Deep ocean floor default
      for (const isl of islands) {
        const dist = Math.hypot(wnx - isl.cx, wnz - isl.cz);
        const falloff = Math.max(0, 1 - dist / isl.r);
        if (falloff > 0) {
          const smoothFalloff = falloff * falloff * (3 - 2 * falloff);
          
          let landH = 0;
          if (isl.volcanic) {
            // Volcanic cone with crater caldera at top
            const coneH = Math.pow(smoothFalloff, 1.15) * isl.height;
            const craterDist = Math.hypot(wnx - isl.cx, wnz - isl.cz);
            const crater = Math.max(0, 1 - craterDist / 0.055);
            const craterCarve = crater * crater * 68.0;
            const ridges = ridgedNoise((wnx + sX) * 4.0, (wnz + sZ) * 4.0, 4, 2.0, 0.5) * 75.0 * smoothFalloff;
            landH = coneH - craterCarve + ridges;
          } else {
            const hills = fbm((wnx + sX) * 3.5, (wnz + sZ) * 3.5, 4, 2.0, 0.5) * 65.0;
            landH = smoothFalloff * isl.height + hills * smoothFalloff;
          }
          maxLand = Math.max(maxLand, landH);
        }
      }

      const edge = Math.min(1 - Math.pow(2 * nx - 1, 8), 1 - Math.pow(2 * nz - 1, 8));
      heightmap[z * res + x] = maxLand * edge - (1 - edge) * 12.0;
    }
  }
}

// Preset: Rolling Hills (gentle undulating countryside, wooded highland swells + flat front valley side)
function _generateRollingHills(seed = Math.random() * 1000) {
  const res = resolution;
  const sX = seed * 0.55;
  const sZ = seed * 1.25;

  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      const nx = x / res;
      const nz = z / res;

      const wX = fbm((nx + seed) * 1.8, (nz + seed) * 1.8, 3, 2.0, 0.5) * 0.08;
      const wZ = fbm((nx + seed + 40) * 1.8, (nz + seed + 40) * 1.8, 3, 2.0, 0.5) * 0.08;
      const wnx = nx + wX;
      const wnz = nz + wZ;

      // Low-frequency harmonic swells for broad 1,800-2,250ft pastoral highlands
      const swell1 = fbm((wnx + sX) * 1.35, (wnz + sZ) * 1.35, 4, 1.8, 0.36);
      const swell2 = fbm((wnx + sX + 80) * 2.7, (wnz + sZ + 80) * 2.7, 4, 1.8, 0.30);
      const meadowDetail = fbm((wnx + sX) * 6.5, (wnz + sZ) * 6.5, 3, 2.0, 0.25) * 15.0;

      // Smoothly flatten one side (+Z front base) into a ground-level valley meadow for lifts & runouts
      const shorelineMeander = fbm((nx + sX) * 2.2, 3.7, 2, 2.0, 0.4) * 0.06;
      const sideT = Math.max(0, Math.min(1, ((0.80 + shorelineMeander) - nz) / 0.24));
      const hillMask = sideT * sideT * (3.0 - 2.0 * sideT);

      const rawHillH = swell1 * 150.0 + swell2 * 72.0 + meadowDetail + 80.0;
      const baseFlat = 4.5;
      const hillH = baseFlat + Math.max(0, rawHillH) * hillMask;

      const edge = Math.min(1 - Math.pow(2 * nx - 1, 12), 1 - Math.pow(2 * nz - 1, 12));
      heightmap[z * res + x] = Math.max(0, hillH * edge);
    }
  }
}

// Consistent C1 constant-pitch curve from 0 (valley floor) to 1 (summit ridge)
// with a smooth curved runout fillet at the bottom and zero flat mid-mountain shelves.
function _smoothConstantPitch(t, fillet = 0.12) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const raw = t < fillet ? (t * t) / (2.0 * fillet) : (t - fillet * 0.5);
  return raw / (1.0 - fillet * 0.5);
}

// Preset: Steep & Deep (massive 10,000ft wide-open alpine powder field with consistent sustained pitch)
function _generateSteepDeep(seed = Math.random() * 1000) {
  const res = resolution;
  const sX = seed * 0.92;
  const sZ = seed * 1.33;
  const diagSign = (seed % 2) > 1.0 ? 1.0 : -1.0;

  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      const nx = x / res;
      const nz = z / res;

      // Mild domain warp for organic sweeping alpine contours
      const wX = fbm((nx + seed) * 2.0, (nz + seed) * 2.0, 3, 2.0, 0.44) * 0.04;
      const wZ = fbm((nx + seed + 60) * 2.0, (nz + seed + 60) * 2.0, 3, 2.0, 0.44) * 0.04;
      const wnx = nx + wX;
      const wnz = nz + wZ;

      // Summit ridge crest near the back (topZ) sloping cleanly down to the valley apron (botZ)
      const crestMeander = fbm((nx + sX) * 1.8, 1.3, 2, 2.0, 0.42) * 0.035;
      const diagSkew = diagSign * (nx - 0.5) * 0.06;
      const topZ = 0.075 + crestMeander + diagSkew;
      const botZ = 0.88 + diagSkew * 0.5;

      // Monotonic fall-line progress: 1.0 at summit crest, 0.0 at bottom runout
      let fallLine;
      if (nz >= topZ) {
        fallLine = Math.max(0, Math.min(1, (botZ - nz) / (botZ - topZ)));
      } else {
        // Steep back face behind summit ridge
        fallLine = Math.max(0, Math.min(1, Math.pow(Math.max(0, nz / topZ), 0.72)));
      }

      // Consistent sustained pitch curve from 10,000ft summit down into smooth valley runout fillet
      const pitchCurve = _smoothConstantPitch(fallLine, 0.14);
      const baseSlopeH = 34.0 + pitchCurve * 946.0;

      // Broad, gentle open-face glacial swells & soft powder rollers (never deep enough to trap a skier)
      const slopeWeight = 0.15 + 0.85 * Math.pow(fallLine, 0.8);
      const broadSwell = fbm((wnx + sX) * 1.6, (wnz + sZ) * 1.6, 3, 2.0, 0.42) * 24.0 * slopeWeight;
      const powderRollers = fbm((wnx + sX + 19) * 3.8, (wnz + sZ + 19) * 3.8, 3, 2.0, 0.40) * 9.0 * slopeWeight;

      // Subtle summit horn crowns right along the high skyline ridge (~10,000ft peak)
      const summitMask = Math.pow(Math.max(0, (fallLine - 0.75) / 0.25), 1.4);
      const summitSwell = Math.max(0, fbm((wnx + sX) * 3.0, 2.4, 2, 2.0, 0.45) + 0.4) * 22.0 * summitMask;

      const totalH = baseSlopeH + broadSwell + powderRollers + summitSwell;

      // Keep side/back borders cleanly sealed without carving artificial cliffs near edges
      const sideEdge = Math.min(1 - Math.pow(2 * nx - 1, 16), 1 - Math.pow(2 * nz - 1, 16));
      heightmap[z * res + x] = Math.max(0, totalH * (0.35 + 0.65 * sideEdge));
    }
  }
  _smoothHeightmap(2, 0.35);

  // Blanket the entire wide-open face and valley floor in deep uninterrupted powder snow
  for (let i = 0; i < res * res; i++) {
    const h = heightmap[i];
    snowmap[i] = Math.min(1.0, Math.max(0, (h - 10.0) / 10.0));
  }
}

function _generatePresetTerrain(preset, seed = Math.random() * 1000) {
  switch (preset) {
    case 'giant_peaks':
      _generateGiantPeaks(seed);
      break;
    case 'pillows':
      _generatePillows(seed);
      break;
    case 'islands':
      _generateIslands(seed);
      break;
    case 'rolling_hills':
      _generateRollingHills(seed);
      break;
    case 'steep_deep':
      _generateSteepDeep(seed);
      break;
    case 'classic':
    default:
      _generateInitialTerrain(seed);
      break;
  }
}

let currentColors = null;

function computeColors(seaLevel, minX = 0, maxX = resolution - 1, minZ = 0, maxZ = resolution - 1) {
  const count = resolution * resolution;
  if (!currentColors || currentColors.length !== count * 3) {
    currentColors = new Float32Array(count * 3);
    minX = 0; maxX = resolution - 1;
    minZ = 0; maxZ = resolution - 1;
  }

  const spacing = size / (resolution - 1);
  const half = size * 0.5;
  const invSpacing2 = 1 / (2 * spacing);

  const startX = Math.max(0, Math.floor(minX) - 2);
  const endX = Math.min(resolution - 1, Math.ceil(maxX) + 2);
  const startZ = Math.max(0, Math.floor(minZ) - 2);
  const endZ = Math.min(resolution - 1, Math.ceil(maxZ) + 2);

  for (let gz = startZ; gz <= endZ; gz++) {
    const wz = gz * spacing - half;
    for (let gx = startX; gx <= endX; gx++) {
      const wx = gx * spacing - half;
      const i = gz * resolution + gx;
      const h = heightmap[i];

      const hL = gx > 0 ? heightmap[gz * resolution + (gx - 1)] : heightmap[gz * resolution + gx];
      const hR = gx < resolution - 1 ? heightmap[gz * resolution + (gx + 1)] : heightmap[gz * resolution + gx];
      const hU = gz > 0 ? heightmap[(gz - 1) * resolution + gx] : heightmap[gz * resolution + gx];
      const hD = gz < resolution - 1 ? heightmap[(gz + 1) * resolution + gx] : heightmap[gz * resolution + gx];

      const gradX = (hR - hL) * invSpacing2;
      const gradZ = (hD - hU) * invSpacing2;
      const steepness = Math.sqrt(gradX * gradX + gradZ * gradZ);

      const curvature = hL + hR + hU + hD - 4.0 * h;

      const c = _colorForHeight(h, seaLevel, steepness, snowmap[i], curvature, grassmap ? grassmap[i] : 0, wx, wz);
      currentColors[i * 3 + 0] = c.r;
      currentColors[i * 3 + 1] = c.g;
      currentColors[i * 3 + 2] = c.b;
    }
  }
  return currentColors;
}

let baseSmoothHeightmap = null;

self.onmessage = function (e) {
  const msg = e.data;

  if (msg.type === 'init') {
    baseSmoothHeightmap = null;
    size = msg.size || 200;
    resolution = msg.resolution || 256;
    currentColors = null;
    
    heightmap = new Float32Array(resolution * resolution);
    snowmap = new Float32Array(resolution * resolution);
    grassmap = new Float32Array(resolution * resolution);
    
    if (msg.heightmap && msg.snowmap) {
      heightmap.set(msg.heightmap);
      snowmap.set(msg.snowmap);
      if (msg.grassmap) grassmap.set(msg.grassmap);
    } else {
      _generateInitialTerrain();
    }
    
    if (msg.seaLevel !== undefined) currentSeaLevel = msg.seaLevel;
    if (msg.snowPack !== undefined) currentSnowPack = msg.snowPack;
    const colors = computeColors(currentSeaLevel);
    
    self.postMessage({
      type: 'init_done',
      heightmap: new Float32Array(heightmap), // copy to send back
      snowmap: new Float32Array(snowmap),
      grassmap: new Float32Array(grassmap),
      colors: colors
    });
  } 
  else if (msg.type === 'sculpt') {
    baseSmoothHeightmap = null;
    const { toolName, cx, cz, radius, strength, isStart, toolState, noiseAmount } = msg;
    const tool = TOOLS[toolName];
    
    if (tool && tool.apply) {
      // Re-hydrate any necessary state for continuous tools like Ramp or Flatten
      if (toolState) {
        Object.assign(tool, toolState);
      }
      
      const mapToApply = tool.isGrassBrush ? grassmap : (tool.isSnowBrush ? snowmap : heightmap);
      tool.apply(mapToApply, resolution, cx, cz, radius, strength, isStart, noiseAmount, snowmap, heightmap, grassmap);
      
      // Sanitize: replace any NaNs with 0 to prevent disappearing terrain
      for (let i = 0; i < heightmap.length; i++) {
        if (isNaN(heightmap[i])) heightmap[i] = 0;
        if (isNaN(snowmap[i])) snowmap[i] = 0;
        if (isNaN(grassmap[i])) grassmap[i] = 0;
      }

      const colors = computeColors(currentSeaLevel, cx - radius, cx + radius, cz - radius, cz + radius);
      
      self.postMessage({
        type: 'sculpt_done',
        heightmap: new Float32Array(heightmap),
        snowmap: new Float32Array(snowmap),
        grassmap: new Float32Array(grassmap),
        colors: colors,
        // Send state back so main thread can store it if needed
        toolState: {
           _targetHeight: tool._targetHeight,
           _startX: tool._startX,
           _startZ: tool._startZ,
           _startH: tool._startH
        }
      });
    }
  }
  else if (msg.type === 'shiftGlobal') {
    baseSmoothHeightmap = null;
    const { delta } = msg;
    for (let i = 0; i < heightmap.length; i++) {
      heightmap[i] += delta;
    }
    currentColors = null;
    const colors = computeColors(currentSeaLevel);
    self.postMessage({
      type: 'shift_done',
      heightmap: new Float32Array(heightmap),
      colors: colors
    });
  }
  else if (msg.type === 'reset') {
    baseSmoothHeightmap = null;
    heightmap.fill(0);
    snowmap.fill(0);
    grassmap.fill(0);
    currentColors = null;
    const colors = computeColors(currentSeaLevel);

    self.postMessage({
      type: 'reset_done',
      heightmap: new Float32Array(heightmap),
      snowmap: new Float32Array(snowmap),
      grassmap: new Float32Array(grassmap),
      colors: colors
    });
  }
  else if (msg.type === 'updateSeaLevel') {
    currentSeaLevel = msg.seaLevel;
    const colors = computeColors(currentSeaLevel);
    self.postMessage({
      type: 'colors_update',
      colors: colors
    });
  }
  else if (msg.type === 'updateHeightmap') {
    baseSmoothHeightmap = null;
    if (msg.heightmap) heightmap.set(msg.heightmap);
    const colors = computeColors(currentSeaLevel);
    self.postMessage({
      type: 'colors_update',
      colors: colors,
      heightmap: new Float32Array(heightmap)
    });
  }
  else if (msg.type === 'updateSnowPack') {
    currentSnowPack = msg.snowPack;
    const colors = computeColors(currentSeaLevel);
    self.postMessage({
      type: 'colors_update',
      colors: colors
    });
  }
  else if (msg.type === 'smoothStart') {
    baseSmoothHeightmap = new Float32Array(heightmap);
  }
  else if (msg.type === 'smoothGlobal') {
    const value = msg.value !== undefined ? msg.value : (msg.strength ? msg.strength * 100 : 0);
    
    if (!baseSmoothHeightmap) {
      baseSmoothHeightmap = new Float32Array(heightmap);
    }

    if (value <= 0) {
      heightmap.set(baseSmoothHeightmap);
    } else {
      heightmap.set(baseSmoothHeightmap);

      const passes = Math.min(8, Math.ceil(value / 12));
      const strength = Math.min(0.75, (value / 100) * 0.85);

      for (let p = 0; p < passes; p++) {
        const copy = new Float32Array(heightmap);
        for (let gz = 0; gz < resolution; gz++) {
          for (let gx = 0; gx < resolution; gx++) {
            const i = gz * resolution + gx;
            let sum = 0;
            let count = 0;
            for (let dz = -1; dz <= 1; dz++) {
              for (let dx = -1; dx <= 1; dx++) {
                const nx = gx + dx;
                const nz = gz + dz;
                if (nx >= 0 && nx < resolution && nz >= 0 && nz < resolution) {
                  sum += copy[nz * resolution + nx];
                  count++;
                }
              }
            }
            const avg = sum / count;
            heightmap[i] += (avg - heightmap[i]) * strength;
          }
        }
      }
    }

    for (let i = 0; i < heightmap.length; i++) {
      if (isNaN(heightmap[i])) heightmap[i] = 0;
    }

    currentColors = null;
    const colors = computeColors(currentSeaLevel);
    self.postMessage({
      type: 'smooth_done',
      heightmap: new Float32Array(heightmap),
      colors: colors
    });
  }
  else if (msg.type === 'flattenPad') {
    baseSmoothHeightmap = null;
    const { wx, wz, radius } = msg;
    const half = size / 2;
    const cx = Math.round(((wx + half) / size) * (resolution - 1));
    const cz = Math.round(((wz + half) / size) * (resolution - 1));
    
    if (cx >= 0 && cx < resolution && cz >= 0 && cz < resolution) {
      const gridRadius = Math.ceil((radius / size) * (resolution - 1));
      const targetIndex = cz * resolution + cx;
      const targetH = heightmap[targetIndex] || 0;

      const minX = Math.max(0, cx - gridRadius);
      const maxX = Math.min(resolution - 1, cx + gridRadius);
      const minZ = Math.max(0, cz - gridRadius);
      const maxZ = Math.min(resolution - 1, cz + gridRadius);

      for (let gz = minZ; gz <= maxZ; gz++) {
        for (let gx = minX; gx <= maxX; gx++) {
          const dx = gx - cx;
          const dz = gz - cz;
          const dist = Math.sqrt(dx * dx + dz * dz);
          if (dist <= gridRadius) {
            const t = dist / gridRadius;
            const falloff = (1 - t * t) * (1 - t * t);
            const i = gz * resolution + gx;
            heightmap[i] = heightmap[i] * (1 - falloff) + targetH * falloff;
          }
        }
      }

      currentColors = null;
      const colors = computeColors(currentSeaLevel, minX, maxX, minZ, maxZ);
      self.postMessage({
        type: 'colors_update',
        heightmap: new Float32Array(heightmap),
        colors: colors
      });
    }
  }
  else if (msg.type === 'generatePreset') {
    baseSmoothHeightmap = null;
    currentColors = null;
    const { preset, seaLevel, snowPack, seed } = msg;
    if (seaLevel !== undefined) currentSeaLevel = seaLevel;
    if (snowPack !== undefined) currentSnowPack = snowPack;

    heightmap.fill(0);
    snowmap.fill(0);
    grassmap.fill(0);

    _generatePresetTerrain(preset, seed !== undefined ? seed : Math.random() * 1000);

    for (let i = 0; i < heightmap.length; i++) {
      if (isNaN(heightmap[i])) heightmap[i] = 0;
      if (isNaN(snowmap[i])) snowmap[i] = 0;
      if (isNaN(grassmap[i])) grassmap[i] = 0;
    }

    const colors = computeColors(currentSeaLevel);

    self.postMessage({
      type: 'preset_done',
      preset: preset,
      heightmap: new Float32Array(heightmap),
      snowmap: new Float32Array(snowmap),
      grassmap: new Float32Array(grassmap),
      colors: colors
    });
  }
};
