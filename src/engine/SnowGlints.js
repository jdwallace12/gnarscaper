import * as THREE from 'three/webgpu';

/**
 * Glistening diamond snow micro-sparkles scattered across the terrain snow surface.
 * Inspired by Grand Mountain Adventure's sunlit snow glint effect.
 */
export class SnowGlints {
  constructor(terrain, count = 2500) {
    this.terrain = terrain;
    this.count = count;
    this.group = new THREE.Group();

    this.geometry = new THREE.BufferGeometry();
    this._positions = new Float32Array(count * 3);
    this._phases = new Float32Array(count);
    this._baseSizes = new Float32Array(count);

    // Populate initial sparkle cloud around origin
    for (let i = 0; i < count; i++) {
      const rx = (Math.random() - 0.5) * 180;
      const rz = (Math.random() - 0.5) * 180;
      const h = this.terrain.getInterpolatedHeight(rx, rz);

      this._positions[i * 3 + 0] = rx;
      this._positions[i * 3 + 1] = h + 0.05;
      this._positions[i * 3 + 2] = rz;

      this._phases[i] = Math.random() * Math.PI * 2;
      this._baseSizes[i] = 0.25 + Math.random() * 0.45;
    }

    this.geometry.setAttribute('position', new THREE.BufferAttribute(this._positions, 3));

    // Sparkling star material
    this.material = new THREE.PointsMaterial({
      color: 0xfff7fb,
      size: 0.45,
      transparent: true,
      opacity: 0.85,
      sizeAttenuation: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });

    this.mesh = new THREE.Points(this.geometry, this.material);
    this.group.add(this.mesh);

    this._time = 0;
    this._lastCenter = new THREE.Vector3();
    this._hasCenter = false;
  }

  /** Re-snap all sparkles to the current terrain height & snow cover (call after preset/init load) */
  refresh() {
    const posAttr = this.geometry.attributes.position;
    const array = posAttr.array;
    for (let i = 0; i < this.count; i++) {
      const x = array[i * 3 + 0];
      const z = array[i * 3 + 2];
      const snowCover = this.terrain.getSnowCover(x, z);
      const h = this.terrain.getInterpolatedHeight(x, z);
      array[i * 3 + 1] = (snowCover > 0.1) ? h + 0.05 : -1000;
    }
    posAttr.needsUpdate = true;
    this._hasCenter = false;
  }

  update(dt, centerPos) {
    if (!centerPos) return;

    this._time += dt;

    // Twinkle opacity oscillation (cheap uniform update; no buffer upload needed)
    this.material.opacity = 0.75 + Math.sin(this._time * 5.0) * 0.15;

    // Skip iterating all 2,500 sparkles unless viewer/skier moved at least 1 unit
    const moveDx = centerPos.x - this._lastCenter.x;
    const moveDz = centerPos.z - this._lastCenter.z;
    if (this._hasCenter && (moveDx * moveDx + moveDz * moveDz) < 1.0) {
      return;
    }

    this._lastCenter.copy(centerPos);
    this._hasCenter = true;

    const posAttr = this.geometry.attributes.position;
    const array = posAttr.array;
    const radius = 90;
    const diameter = radius * 2;
    let anyWrapped = false;

    // Shift sparkles as the camera/player moves so sparkles always envelope the viewer
    for (let i = 0; i < this.count; i++) {
      let x = array[i * 3 + 0];
      let z = array[i * 3 + 2];

      let dx = x - centerPos.x;
      let dz = z - centerPos.z;

      let wrap = false;
      while (dx > radius) { x -= diameter; dx -= diameter; wrap = true; }
      while (dx < -radius) { x += diameter; dx += diameter; wrap = true; }
      while (dz > radius) { z -= diameter; dz -= diameter; wrap = true; }
      while (dz < -radius) { z += diameter; dz += diameter; wrap = true; }

      if (wrap) {
        const snowCover = this.terrain.getSnowCover(x, z);
        const h = this.terrain.getInterpolatedHeight(x, z);
        array[i * 3 + 0] = x;
        array[i * 3 + 1] = (snowCover > 0.1) ? h + 0.05 : -1000; // Hide off snow
        array[i * 3 + 2] = z;
        anyWrapped = true;
      }
    }

    if (anyWrapped) {
      posAttr.needsUpdate = true;
    }
  }
}
