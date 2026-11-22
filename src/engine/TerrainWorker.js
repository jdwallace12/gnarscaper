import * as THREE from 'three';
import { TOOLS } from '../tools/tools.js';
import { fbm, ridgedNoise } from './noise.js';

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

function _colorForHeight(h, seaLevel, steepness = 0, snowAmount = 0, curvature = 0, grassAmount = 0) {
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

  const packFactor = currentSnowPack / 100.0;
  
  // Base elevation where snow line starts. 
  // At 50% slider, this is exactly the original seaLevel + 57!
  const baseElevation = (seaLevel + 57) - (packFactor - 0.5) * 40.0;
  
  const flatness = Math.max(0, 1.0 - steepness * 2.0);
  
  // Ridges/crests (curvature < 0) only get wind-scoured if they are steep.
  // Smooth peaks or ridges (low steepness) bypass the wind-scour penalty!
  const windScour = curvature < 0 ? curvature * Math.min(1.0, steepness * 3.0) : curvature;
  
  // Concavity and flatness score helps snow accumulate lower in couloirs/valleys,
  // while convex ridges push the snow line higher.
  const score = flatness * 0.4 + windScour * 0.6;
  
  // Adjust height based on local terrain features
  const effectiveHeight = h + score * 15.0;
  
  // Natural snow scales smoothly over a 15-unit transition zone
  const naturalSnow = Math.min(1.0, Math.max(0, (effectiveHeight - baseElevation) / 15.0));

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
      const baseScale = 3.5;
      const base = fbm((wnx + seedX) * baseScale, (wnz + seedZ) * baseScale, 6, 2.0, 0.5);

      const ridgeScale = 4.0;
      const ridged = ridgedNoise((wnx + seedX) * ridgeScale, (wnz + seedZ) * ridgeScale, 5, 2.2, 0.5);

      const detailScale = 12.0;
      const detail = fbm((wnx + seedX) * detailScale, (wnz + seedZ) * detailScale, 4, 2.0, 0.45);

      const ridgeBlend = envelope * 0.7 + 0.3;
      const mainNoise = base * (1 - ridgeBlend) + ridged * ridgeBlend;

      // Base terrain: higher average elevation with more amplitude for rolling green hills
      const baseTerrainHeight = (base + 0.3) * 40.0;
      
      // Scale height: taller mountains with dramatic relief
      const mountainHeight = (mainNoise * 90.0 + detail * 15.0);

      // Combine base terrain with mountain spine
      heightmap[z * res + x] = baseTerrainHeight + mountainHeight * falloff;
      
      // ---- Edge falloff ---- 
      // Smooth terrain to zero at map boundaries
      const edgeX = 1 - Math.pow(2 * nx - 1, 6);
      const edgeZ = 1 - Math.pow(2 * nz - 1, 6);
      heightmap[z * res + x] *= Math.min(edgeX, edgeZ);
    }
  }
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

      // Aggressive multi-octave domain warping
      const wX = fbm((nx + sWarp) * 3.2, (nz + sWarp) * 3.2, 4, 2.0, 0.5) * 0.22;
      const wZ = fbm((nx + sWarp + 120) * 3.2, (nz + sWarp + 120) * 3.2, 4, 2.0, 0.5) * 0.22;
      const wnx = nx + wX;
      const wnz = nz + wZ;

      const cx = (wnx - 0.5) * 2;
      const cz = (wnz - 0.5) * 2;
      const centerDist = Math.sqrt(cx * cx + cz * cz);
      const massifFalloff = Math.max(0, 1 - centerDist * 0.72);

      // Razor sharp ridged multifractals
      const ridge1 = ridgedNoise((wnx + sX) * 2.8, (wnz + sZ) * 2.8, 6, 2.2, 0.56);
      const ridge2 = ridgedNoise((wnx + sX + 45) * 5.2, (wnz + sZ + 45) * 5.2, 5, 2.1, 0.52);
      const baseFbm = fbm((wnx + sX) * 3.0, (wnz + sZ) * 3.0, 5, 2.0, 0.5);
      const fineRock = fbm((wnx + sX) * 14.0, (wnz + sZ) * 14.0, 4, 2.0, 0.45);

      // Exponential sharpening creates soaring alpine horns & cirque walls
      const peakHeights = Math.pow(ridge1, 1.35) * 125.0 + Math.pow(ridge2, 1.5) * 38.0;
      const valleys = baseFbm * 22.0 + fineRock * 10.0;

      const totalH = 8.0 + (peakHeights + valleys) * (0.35 + massifFalloff * 0.65);

      const edge = Math.min(1 - Math.pow(2 * nx - 1, 6), 1 - Math.pow(2 * nz - 1, 6));
      heightmap[z * res + x] = Math.max(0, totalH * edge);
    }
  }
}

// Preset: Alpine Lakes (glacial cirques, deep water tarns, towering granite headwalls)
function _generateAlpineLakes(seed = Math.random() * 1000) {
  const res = resolution;
  const sX = seed * 0.81;
  const sZ = seed * 1.19;

  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      const nx = x / res;
      const nz = z / res;

      const wX = fbm((nx + seed) * 3.0, (nz + seed) * 3.0, 3, 2.0, 0.5) * 0.12;
      const wZ = fbm((nx + seed + 77) * 3.0, (nz + seed + 77) * 3.0, 3, 2.0, 0.5) * 0.12;
      const wnx = nx + wX;
      const wnz = nz + wZ;

      // Towering mountain amphitheaters enclosing the lakes
      const mtnBase = fbm((wnx + sX) * 2.8, (wnz + sZ) * 2.8, 6, 2.0, 0.5) * 52.0;
      const mtnRidges = ridgedNoise((wnx + sX) * 3.4, (wnz + sZ) * 3.4, 5, 2.1, 0.55) * 65.0;
      const detail = fbm((wnx + sX) * 12.0, (wnz + sZ) * 12.0, 3, 2.0, 0.4) * 8.0;

      // Lake basins: deep U-shaped hollows carved below seaLevel (12)
      // Lake 1: broad central glacial tarn
      const d1 = Math.hypot((wnx - 0.46) * 1.3, (wnz - 0.48) * 0.9);
      const lake1 = Math.max(0, 1 - d1 / 0.28);
      const carve1 = lake1 * lake1 * (3 - 2 * lake1) * 52.0;

      // Lake 2: high hanging tarn in eastern cirque
      const d2 = Math.hypot((wnx - 0.72) * 1.1, (wnz - 0.32) * 1.1);
      const lake2 = Math.max(0, 1 - d2 / 0.17);
      const carve2 = lake2 * lake2 * (3 - 2 * lake2) * 42.0;

      // Lake 3: southwestern fjord inlet
      const d3 = Math.hypot((wnx - 0.26) * 1.2, (wnz - 0.68) * 1.0);
      const lake3 = Math.max(0, 1 - d3 / 0.18);
      const carve3 = lake3 * lake3 * (3 - 2 * lake3) * 38.0;

      const totalMtn = 20.0 + mtnBase + mtnRidges + detail - (carve1 + carve2 + carve3);

      const edge = Math.min(1 - Math.pow(2 * nx - 1, 6), 1 - Math.pow(2 * nz - 1, 6));
      heightmap[z * res + x] = Math.max(-6, totalMtn * edge);
    }
  }
}

// Preset: Islands (volcanic archipelago with sandy coastlines and ocean perimeter)
function _generateIslands(seed = Math.random() * 1000) {
  const res = resolution;
  const sX = seed * 0.67;
  const sZ = seed * 1.45;

  // Island cluster: central volcanic peak + satellite islets
  const islands = [
    { cx: 0.48, cz: 0.48, r: 0.35, height: 90.0, volcanic: true },
    { cx: 0.24, cz: 0.28, r: 0.19, height: 46.0, volcanic: false },
    { cx: 0.74, cz: 0.70, r: 0.22, height: 54.0, volcanic: false },
    { cx: 0.26, cz: 0.74, r: 0.17, height: 38.0, volcanic: false }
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
            const coneH = smoothFalloff * isl.height;
            const craterDist = Math.hypot(wnx - isl.cx, wnz - isl.cz);
            const crater = Math.max(0, 1 - craterDist / 0.05);
            const craterCarve = crater * crater * 22.0;
            const ridges = ridgedNoise((wnx + sX) * 4.0, (wnz + sZ) * 4.0, 4, 2.0, 0.5) * 24.0 * smoothFalloff;
            landH = coneH - craterCarve + ridges;
          } else {
            const hills = fbm((wnx + sX) * 3.5, (wnz + sZ) * 3.5, 4, 2.0, 0.5) * 24.0;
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

// Preset: Rolling Hills (gentle undulating countryside, grassy swales & soft knolls)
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

      // Low-frequency harmonic swells
      const swell1 = fbm((wnx + sX) * 1.9, (wnz + sZ) * 1.9, 4, 1.8, 0.38);
      const swell2 = fbm((wnx + sX + 80) * 3.8, (wnz + sZ + 80) * 3.8, 4, 1.8, 0.32);
      const meadowDetail = fbm((wnx + sX) * 8.0, (wnz + sZ) * 8.0, 3, 2.0, 0.28) * 4.5;

      const hillH = (swell1 * 28.0 + swell2 * 14.0 + meadowDetail + 15.0);

      const edge = Math.min(1 - Math.pow(2 * nx - 1, 6), 1 - Math.pow(2 * nz - 1, 6));
      heightmap[z * res + x] = Math.max(0, hillH * edge);
    }
  }
}

// Preset: Steep & Deep (massive 8,000ft alpine relief, sustained vertical fall line, powder bowls & chutes)
function _generateSteepDeep(seed = Math.random() * 1000) {
  const res = resolution;
  const sX = seed * 0.92;
  const sZ = seed * 1.33;
  const isDiagonalA = (seed % 2) > 1.0;

  for (let z = 0; z < res; z++) {
    for (let x = 0; x < res; x++) {
      const nx = x / res;
      const nz = z / res;

      // Domain warping for natural organic mountain topography
      const wX = fbm((nx + seed) * 3.2, (nz + seed) * 3.2, 4, 2.0, 0.5) * 0.16;
      const wZ = fbm((nx + seed + 60) * 3.2, (nz + seed + 60) * 3.2, 4, 2.0, 0.5) * 0.16;
      const wnx = nx + wX;
      const wnz = nz + wZ;

      // Consistent sustained fall line down the entire face (0 at valley, 1 at summit ridge)
      let fallLine = isDiagonalA ? (1.0 - (wnx * 0.55 + wnz * 0.55)) : (1.0 - ((1 - wnx) * 0.55 + wnz * 0.55));
      fallLine = Math.max(0, Math.min(1, fallLine));

      // Massive vertical drop from peak to valley floor (~620 units = 6,200 ft vertical relief)
      const verticalDrop = Math.pow(fallLine, 1.3) * 620.0;

      // Towering horn peaks, razor-sharp summit arêtes, and headwalls (up to ~160 units)
      const hornNoise = ridgedNoise((wnx + sX) * 3.6, (wnz + sZ) * 3.6, 5, 2.2, 0.55);
      const horns = Math.pow(hornNoise, 1.4) * 155.0 * (0.2 + fallLine * 0.8);

      // Deep carved powder chutes & couloirs
      const chutes = ridgedNoise((wnx + sX) * 5.2, (wnz + sZ) * 5.2, 5, 2.2, 0.5) * 65.0 * (0.3 + fallLine * 0.7);

      // Rolling powder bowls, pillows & benches
      const pillows = fbm((wnx + sX) * 7.5, (wnz + sZ) * 7.5, 4, 2.0, 0.45) * 45.0 * (0.3 + fallLine * 0.7);

      // Micro terrain rollers and wind lips
      const microRollers = fbm((wnx + sX) * 15.0, (wnz + sZ) * 15.0, 3, 2.0, 0.4) * 12.0 * (0.2 + fallLine * 0.8);

      const totalH = 8.0 + verticalDrop + horns + chutes + pillows + microRollers;

      // Edge falloff to keep edges clean without clipping the summit
      const edge = Math.min(1 - Math.pow(2 * nx - 1, 8), 1 - Math.pow(2 * nz - 1, 8));
      heightmap[z * res + x] = Math.max(0, totalH * edge);
    }
  }
}

function _generatePresetTerrain(preset, seed = Math.random() * 1000) {
  switch (preset) {
    case 'giant_peaks':
      _generateGiantPeaks(seed);
      break;
    case 'alpine_lakes':
      _generateAlpineLakes(seed);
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
  const invSpacing2 = 1 / (2 * spacing);

  const startX = Math.max(0, Math.floor(minX) - 2);
  const endX = Math.min(resolution - 1, Math.ceil(maxX) + 2);
  const startZ = Math.max(0, Math.floor(minZ) - 2);
  const endZ = Math.min(resolution - 1, Math.ceil(maxZ) + 2);

  for (let gz = startZ; gz <= endZ; gz++) {
    for (let gx = startX; gx <= endX; gx++) {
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

      const c = _colorForHeight(h, seaLevel, steepness, snowmap[i], curvature, grassmap ? grassmap[i] : 0);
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
