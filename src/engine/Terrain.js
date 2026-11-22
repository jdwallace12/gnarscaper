import * as THREE from "three/webgpu";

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

    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: false,
      roughness: 0.68,
      metalness: 0.02,
    });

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
    
    // Calculate dynamic snow using the custom physical snow accumulation score
    const packFactor = this.snowPack / 100.0;
    
    // Base elevation where snow line starts. 
    // At 50% slider, this is exactly the original seaLevel + 57!
    const baseElevation = (this.seaLevel + 57) - (packFactor - 0.5) * 40.0;
    
    const flatness = Math.max(0, 1.0 - steepness * 2.0);
    const curvature = hL + hR + hU + hD - 4.0 * h;
    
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
