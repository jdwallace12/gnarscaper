import * as THREE from "three/webgpu";
import {
  varying,
  positionGeometry,
  normalLocal,
  cameraPosition,
  vertexColor,
  mx_noise_vec3,
  mx_noise_float,
  vec3,
  float,
  smoothstep,
  mix,
  min,
  clamp,
  transformNormalToView,
} from "three/tsl";
import { computeNaturalSnow } from "./snowMath.js";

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

    // Initialize Worker
    this.worker = new Worker(new URL('./TerrainWorker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = this._onWorkerMessage.bind(this);

    // Track tool state from worker
    this._toolState = {};

    this.onInitListeners = [];

    this.worker.postMessage({
      type: 'init',
      size: this.size,
      resolution: this.resolution,
      snowPack: this.snowPack
    });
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

    // Triplanar 3D procedural normal detail: craggy granite on rock vs. wind sastrugi & crystal grain on snow
    const rockNoise = mx_noise_vec3(vPos.mul(0.38))
      .add(mx_noise_vec3(vPos.mul(1.35)).mul(0.45));
    const snowNoise = mx_noise_vec3(vec3(vPos.x.mul(0.26), vPos.y.mul(0.26), vPos.z.mul(0.52)))
      .add(mx_noise_vec3(vPos.mul(2.1)).mul(0.35));

    const detailVec = mix(rockNoise.mul(0.20), snowNoise.mul(0.06), snowMask).mul(detailFade);
    const perturbedLocalN = vLocalN.add(detailVec).normalize();

    // Mineral micro-grain on rock/grass + subtle sunlit crystal facet sparkle on snow
    const mineralGrain = mx_noise_float(vPos.mul(0.65));
    const snowSparkle = smoothstep(0.24, 0.56, mx_noise_float(vPos.mul(4.8)));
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

  /* ---- Worker Handling ---- */

  _onWorkerMessage(e) {
    const msg = e.data;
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
    
    this.worker.postMessage({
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
    this.worker.postMessage({ type: 'reset' });
  }

  shiftGlobalHeight(delta) {
    this.worker.postMessage({ type: 'shiftGlobal', delta });
  }

  /** Paint / Sculpt asynchronously via Worker */
  sculpt(toolName, cx, cz, radius, strength, isStart, noiseAmount) {
    this.worker.postMessage({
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
    this.worker.postMessage({
      type: 'generatePreset',
      preset: presetId,
      seaLevel: this.seaLevel,
      snowPack: this.snowPack
    });
  }

  /** Push modified heightmap to worker to update geometry and colors */
  updateHeightmap() {
    this.worker.postMessage({ type: 'updateHeightmap', heightmap: this.heightmap });
  }

  /** Update coloring based on sea level */
  updateMesh(seaLevel = 0) {
    this.seaLevel = seaLevel;
    this.worker.postMessage({ type: 'updateSeaLevel', seaLevel });
  }

  /** Update coloring based on snow pack density */
  updateSnowPack(snowPack = 50) {
    this.snowPack = snowPack;
    this.worker.postMessage({ type: 'updateSnowPack', snowPack });
  }

  /** Capture pre-smooth baseline snapshot */
  smoothStart() {
    this.worker.postMessage({ type: 'smoothStart' });
  }

  /** Apply global smoothing (0-100) across the whole terrain heightmap */
  smoothGlobal(value = 0) {
    this.worker.postMessage({ type: 'smoothGlobal', value });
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

    this.worker.postMessage({ type: 'flattenPad', wx, wz, radius });
    this.updateHeightmap();
  }
}
