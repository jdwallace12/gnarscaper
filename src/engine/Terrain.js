import * as THREE from "three/webgpu";
import {
  varying,
  positionGeometry,
  normalLocal,
  cameraPosition,
  vertexColor,
  texture,
  vec2,
  vec3,
  float,
  smoothstep,
  mix,
  min,
  clamp,
  transformNormalToView,
} from "three/tsl";
import { computeNaturalSnow } from "./snowMath.js";
import { handleTerrainCommand } from "./TerrainWorker.js";

export class Terrain {
  /**
   * @param {number} size
   * @param {number} resolution
   */
  constructor(size = 200, resolution = 256) {
    this.size = size;
    this.resolution = resolution;
    this.heightmap = new Float32Array(resolution * resolution);
    this.snowmap = new Float32Array(resolution * resolution);
    this.grassmap = new Float32Array(resolution * resolution);
    this.snowPack = 100;
    this.seaLevel = 1;

    this.geometry = new THREE.PlaneGeometry(
      size,
      size,
      resolution - 1,
      resolution - 1,
    );
    this.geometry.rotateX(-Math.PI / 2); // lay flat

    const count = this.geometry.attributes.position.count;
    const colors = new Float32Array(count * 3);
    this.geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    this.material = this._createTerrainMaterial();

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;

    // Run terrain generation/sculpting on the main thread (no Web Worker)
    this._toolState = {};
    this.onInitListeners = [];

    this._dispatchTerrain({
      type: 'init',
      size: this.size,
      resolution: this.resolution,
      snowPack: this.snowPack
    }, true);
  }

  _createDetailNoiseTexture(size = 128) {
    // Seamless periodic value noise helper (exact wrap at period P)
    const hash2 = (x, y, seed) => {
      let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
      n = (n ^ (n >>> 13)) >>> 0;
      n = Math.imul(n, 1274126177) >>> 0;
      return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
    };
    const tileNoise = (u, v, period, seed) => {
      const fx = u * period;
      const fy = v * period;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const ix0 = ((x0 % period) + period) % period;
      const iy0 = ((y0 % period) + period) % period;
      const ix1 = (ix0 + 1) % period;
      const iy1 = (iy0 + 1) % period;
      const a = hash2(ix0, iy0, seed);
      const b = hash2(ix1, iy0, seed);
      const c = hash2(ix0, iy1, seed);
      const d = hash2(ix1, iy1, seed);
      return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
    };

    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        // R, G, B: smooth tileable noise channels for normal perturbation
        const nx = tileNoise(u, v, 8, 11) * 0.65 + tileNoise(u, v, 16, 23) * 0.35;
        const ny = tileNoise(u, v, 8, 37) * 0.65 + tileNoise(u, v, 16, 53) * 0.35;
        const nz = tileNoise(u, v, 8, 71) * 0.65 + tileNoise(u, v, 16, 89) * 0.35;
        // A: higher-frequency grain & sparkle channel
        const grain = tileNoise(u, v, 24, 101) * 0.6 + tileNoise(u, v, 48, 131) * 0.4;

        const idx = (y * size + x) * 4;
        data[idx + 0] = Math.round(nx * 255);
        data[idx + 1] = Math.round(ny * 255);
        data[idx + 2] = Math.round(nz * 255);
        data[idx + 3] = Math.round(grain * 255);
      }
    }

    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  }

  _createTerrainMaterial() {
    const vPos = varying(positionGeometry, "vTerrainPos");
    const vLocalN = varying(normalLocal, "vTerrainN");
    const vCol = vertexColor().rgb;

    // Snow colors stay bright across all RGB channels (>= 0.70), while rock/grass/sand stay <= 0.50
    const minChan = min(vCol.r, min(vCol.g, vCol.b));
    const snowMask = smoothstep(0.56, 0.74, minChan);

    // Distance fade keeps close slopes crisp while preventing shimmer on far alpine ridges
    const camDist = cameraPosition.sub(vPos).length();
    const detailFade = float(1.0).sub(smoothstep(45.0, 220.0, camDist));

    // Pre-baked seamless RGBA noise texture replaces 6 expensive 3D procedural noise evaluations per pixel
    this._detailTex = this._createDetailNoiseTexture(128);
    const baseSample = texture(this._detailTex, vPos.xz.mul(0.05));
    const snowSample = texture(this._detailTex, vec2(vPos.x.mul(0.032), vPos.z.mul(0.064)));
    const fineSample = texture(this._detailTex, vPos.xz.mul(0.16));

    const rockNoise = baseSample.rgb.mul(2.0).sub(1.0)
      .add(fineSample.rgb.mul(2.0).sub(1.0).mul(0.45));
    const snowNoise = snowSample.rgb.mul(2.0).sub(1.0)
      .add(fineSample.rgb.mul(2.0).sub(1.0).mul(0.35));

    const detailVec = mix(rockNoise.mul(0.20), snowNoise.mul(0.06), snowMask).mul(detailFade);
    const perturbedLocalN = vLocalN.add(detailVec).normalize();

    // Mineral micro-grain on rock/grass + subtle sunlit crystal facet sparkle on snow
    const mineralGrain = fineSample.a.mul(2.0).sub(1.0);
    const snowSparkle = smoothstep(0.62, 0.78, fineSample.a);
    const rockColor = clamp(vCol.mul(float(1.0).add(mineralGrain.mul(0.14).mul(detailFade))), 0.0, 1.0);
    const snowColor = clamp(vCol.add(snowSparkle.mul(0.035).mul(detailFade)), 0.0, 1.0);

    const mat = new THREE.MeshStandardNodeMaterial({
      vertexColors: true,
      flatShading: false,
      roughness: 0.68,
      metalness: 0.02,
    });
    mat.normalNode = transformNormalToView(perturbedLocalN);
    mat.colorNode = mix(rockColor, snowColor, snowMask);
    mat.roughnessNode = mix(float(0.88), mix(float(0.56), float(0.32), snowSparkle), snowMask);
    return mat;
  }

  addOnInitListener(callback) {
    this.onInitListeners.push(callback);
  }

  /* ---- Terrain Engine Handling ---- */

  _dispatchTerrain(msg, deferNotify = false) {
    handleTerrainCommand(msg, (out) => {
      if (deferNotify) {
        queueMicrotask(() => this._onTerrainMessage(out));
      } else {
        this._onTerrainMessage(out);
      }
    });
  }

  _onTerrainMessage(msg) {
    if (msg.heightmap) this.heightmap.set(msg.heightmap);
    if (msg.snowmap) this.snowmap.set(msg.snowmap);
    if (msg.grassmap) this.grassmap.set(msg.grassmap);
    if (msg.toolState) this._toolState = msg.toolState;

    if (msg.colors || msg.heightmap) {
      this._applyBuffersToMesh(msg.heightmap, msg.colors);
    }

    if (msg.type === 'init_done' || msg.type === 'preset_done') {
      this.onInitListeners.forEach(cb => cb(msg));
    }
  }

  _applyBuffersToMesh(heights, colors) {
    const pos = this.geometry.attributes.position;
    const col = this.geometry.attributes.color;

    if (heights) {
      for (let i = 0; i < pos.count; i++) {
          pos.setY(i, heights[i]);
      }
      pos.needsUpdate = true;
      this.geometry.computeVertexNormals();
      this.geometry.computeBoundingBox();
      this.geometry.computeBoundingSphere();
    }
    
    if (colors) {
      col.array.set(colors);
      col.needsUpdate = true;
    }
  }

  /* ---- public API ---- */

  getHeight(gx, gz) {
    if (gx < 0 || gx >= this.resolution || gz < 0 || gz >= this.resolution)
      return 0;
    return this.heightmap[gz * this.resolution + gx];
  }

  getSnowAmount(gx, gz) {
    if (gx < 0 || gx >= this.resolution || gz < 0 || gz >= this.resolution)
      return 0;
    return this.snowmap[gz * this.resolution + gx];
  }

  getGrassAmount(gx, gz) {
    if (gx < 0 || gx >= this.resolution || gz < 0 || gz >= this.resolution)
      return 0;
    return this.grassmap[gz * this.resolution + gx];
  }

  setHeight(gx, gz, value) {
    if (gx < 0 || gx >= this.resolution || gz < 0 || gz >= this.resolution)
      return;
    this.heightmap[gz * this.resolution + gx] = value;
  }

  /** Get smooth interpolated height at world position */
  getInterpolatedHeight(wx, wz) {
    const half = this.size / 2;
    const fx = ((wx + half) / this.size) * (this.resolution - 1);
    const fz = ((wz + half) / this.size) * (this.resolution - 1);
    
    if (fx < 0 || fx >= this.resolution - 1 || fz < 0 || fz >= this.resolution - 1) {
      const { gx, gz } = this.worldToGrid(wx, wz);
      return this.getHeight(gx, gz);
    }

    const gx0 = Math.floor(fx);
    const gx1 = gx0 + 1;
    const gz0 = Math.floor(fz);
    const gz1 = gz0 + 1;
    
    const tx = fx - gx0;
    const tz = fz - gz0;
    
    const h00 = this.getHeight(gx0, gz0);
    const h10 = this.getHeight(gx1, gz0);
    const h01 = this.getHeight(gx0, gz1);
    const h11 = this.getHeight(gx1, gz1);
    
    const h0 = h00 * (1 - tx) + h10 * tx;
    const h1 = h01 * (1 - tx) + h11 * tx;
    
    return h0 * (1 - tz) + h1 * tz;
  }

  /** Convert world (x, z) → grid indices */
  worldToGrid(wx, wz) {
    const half = this.size / 2;
    const gx = Math.round(((wx + half) / this.size) * (this.resolution - 1));
    const gz = Math.round(((wz + half) / this.size) * (this.resolution - 1));
    return { gx, gz };
  }

  /** Get cumulative snow cover value (painted or natural/dynamic) at world position */
  getSnowCover(wx, wz) {
    const { gx, gz } = this.worldToGrid(wx, wz);
    const paintSnow = this.getSnowAmount(gx, gz);
    
    const h = this.getInterpolatedHeight(wx, wz);
    
    // Calculate steepness by sampling heights around the position
    const spacing = this.size / (this.resolution - 1);
    const hL = this.getInterpolatedHeight(wx - spacing, wz);
    const hR = this.getInterpolatedHeight(wx + spacing, wz);
    const hU = this.getInterpolatedHeight(wx, wz - spacing);
    const hD = this.getInterpolatedHeight(wx, wz + spacing);
    
    const gradX = (hR - hL) / (2 * spacing);
    const gradZ = (hD - hU) / (2 * spacing);
    const steepness = Math.sqrt(gradX * gradX + gradZ * gradZ);
    
    const curvature = hL + hR + hU + hD - 4.0 * h;
    const naturalSnow = computeNaturalSnow(h, this.seaLevel, this.snowPack, steepness, curvature);

    return Math.max(paintSnow, naturalSnow);
  }

  snapshot() {
    return {
      heightmap: new Float32Array(this.heightmap),
      snowmap: new Float32Array(this.snowmap),
      grassmap: new Float32Array(this.grassmap)
    };
  }

  restore(snap) {
    if (snap.heightmap) this.heightmap.set(snap.heightmap);
    if (snap.snowmap) this.snowmap.set(snap.snowmap);
    if (snap.grassmap) this.grassmap.set(snap.grassmap);
    
    this._dispatchTerrain({
      type: 'init',
      size: this.size,
      resolution: this.resolution,
      heightmap: this.heightmap,
      snowmap: this.snowmap,
      grassmap: this.grassmap,
      snowPack: this.snowPack
    });
  }


  reset(seaLevel = 0) {
    this._dispatchTerrain({ type: 'reset' });
  }

  shiftGlobalHeight(delta) {
    this._dispatchTerrain({ type: 'shiftGlobal', delta });
  }

  /** Paint / Sculpt synchronously on main thread */
  sculpt(toolName, cx, cz, radius, strength, isStart, noiseAmount) {
    this._dispatchTerrain({
      type: 'sculpt',
      toolName,
      cx,
      cz,
      radius,
      strength,
      isStart,
      noiseAmount,
      toolState: this._toolState
    });
  }

  /** Generate a procedural preset terrain */
  generatePreset(presetId, seaLevel = 1, snowPack = 100) {
    this.seaLevel = seaLevel;
    this.snowPack = snowPack;
    this._dispatchTerrain({
      type: 'generatePreset',
      preset: presetId,
      seaLevel: this.seaLevel,
      snowPack: this.snowPack
    });
  }

  /** Push modified heightmap to update geometry and colors */
  updateHeightmap() {
    this._dispatchTerrain({ type: 'updateHeightmap', heightmap: this.heightmap });
  }

  /** Update coloring based on sea level */
  updateMesh(seaLevel = 0) {
    this.seaLevel = seaLevel;
    this._dispatchTerrain({ type: 'updateSeaLevel', seaLevel });
  }

  /** Update coloring based on snow pack density */
  updateSnowPack(snowPack = 50) {
    this.snowPack = snowPack;
    this._dispatchTerrain({ type: 'updateSnowPack', snowPack });
  }

  /** Capture pre-smooth baseline snapshot */
  smoothStart() {
    this._dispatchTerrain({ type: 'smoothStart' });
  }

  /** Apply global smoothing (0-100) across the whole terrain heightmap */
  smoothGlobal(value = 0) {
    this._dispatchTerrain({ type: 'smoothGlobal', value });
  }

  /** Flatten a circular landing/boarding pad in local heightmap & sync with worker */
  flattenPad(wx, wz, radius = 12) {
    const half = this.size / 2;
    const cx = Math.round(((wx + half) / this.size) * (this.resolution - 1));
    const cz = Math.round(((wz + half) / this.size) * (this.resolution - 1));
    if (cx < 0 || cx >= this.resolution || cz < 0 || cz >= this.resolution) return;

    const gridRadius = Math.ceil((radius / this.size) * (this.resolution - 1));
    const targetH = this.getHeight(cx, cz);

    const minX = Math.max(0, cx - gridRadius);
    const maxX = Math.min(this.resolution - 1, cx + gridRadius);
    const minZ = Math.max(0, cz - gridRadius);
    const maxZ = Math.min(this.resolution - 1, cz + gridRadius);

    for (let gz = minZ; gz <= maxZ; gz++) {
      for (let gx = minX; gx <= maxX; gx++) {
        const dx = gx - cx;
        const dz = gz - cz;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist <= gridRadius) {
          const t = dist / gridRadius;
          const falloff = (1 - t * t) * (1 - t * t);
          const i = gz * this.resolution + gx;
          this.heightmap[i] = this.heightmap[i] * (1 - falloff) + targetH * falloff;
        }
      }
    }

    this._dispatchTerrain({ type: 'flattenPad', wx, wz, radius });
    this.updateHeightmap();
  }
}
