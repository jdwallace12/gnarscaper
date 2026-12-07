import * as THREE from 'three/webgpu';
import {
  uniform,
  attribute,
  varying,
  positionGeometry,
  vec3,
  float,
  color,
  mix,
  sin,
  cos,
  normalize,
  smoothstep,
  transformNormalToView
} from 'three/tsl';

export class Water {
  constructor(size = 200, seaLevel = -1, terrain = null) {
    this.size = size;
    this.seaLevel = seaLevel;
    this.terrain = terrain;
    this._time = 0;
    this._hasVisibleWater = false;

    // Subdivided plane for GPU wave displacement
    const segments = 128;
    this.geometry = new THREE.PlaneGeometry(size, size, segments, segments);
    this.geometry.rotateX(-Math.PI / 2);

    const count = this.geometry.attributes.position.count;
    this._depthMap = new Float32Array(count);
    this._depthAttr = new THREE.BufferAttribute(this._depthMap, 1);
    this.geometry.setAttribute('aDepthMult', this._depthAttr);

    // Pad vertical bounds so frustum culling never clips displaced wave crests
    this.geometry.computeBoundingBox();
    this.geometry.boundingBox.expandByVector(new THREE.Vector3(0, 3.5, 0));
    this.geometry.computeBoundingSphere();

    this._uTime = uniform(0);
    this.material = this._createWaterMaterial();

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.position.y = seaLevel;
    this.mesh.receiveShadow = true;

    this.updateDepthMap();
  }

  _createWaterMaterial() {
    const uTime = this._uTime;
    const aDepth = attribute('aDepthMult', 'float');

    // Vertex wave displacement matching static Water.waveHeight(wx, wz, time)
    const px = positionGeometry.x;
    const pz = positionGeometry.z;
    const a1 = px.mul(0.05).add(uTime.mul(0.45));
    const b1 = pz.mul(0.04).add(uTime.mul(0.35));
    const w1 = sin(a1).mul(cos(b1)).mul(1.8);
    const w2 = sin(px.mul(0.09).add(pz.mul(0.07)).add(uTime.mul(0.75))).mul(0.7);
    const w3 = sin(px.mul(0.18).add(uTime.mul(1.15))).mul(cos(pz.mul(0.20).add(uTime.mul(0.95)))).mul(0.3);
    const waveY = w1.add(w2).add(w3).mul(aDepth);

    // Analytical per-pixel wave normals in local space -> view space
    const vWorldXZ = varying(positionGeometry.xz, 'vWaterXZ');
    const vDepth = varying(aDepth, 'vWaterDepth');
    const fx = vWorldXZ.x;
    const fz = vWorldXZ.y;
    const fa1 = fx.mul(0.05).add(uTime.mul(0.45));
    const fb1 = fz.mul(0.04).add(uTime.mul(0.35));
    const fa2 = fx.mul(0.09).add(fz.mul(0.07)).add(uTime.mul(0.75));
    const fa3 = fx.mul(0.18).add(uTime.mul(1.15));
    const fb3 = fz.mul(0.20).add(uTime.mul(0.95));

    const dHx = cos(fa1).mul(cos(fb1)).mul(0.09)
      .add(cos(fa2).mul(0.063))
      .add(cos(fa3).mul(cos(fb3)).mul(0.054))
      .mul(vDepth);
    const dHz = sin(fa1).mul(sin(fb1)).mul(-0.072)
      .add(cos(fa2).mul(0.049))
      .add(sin(fa3).mul(sin(fb3)).mul(-0.060))
      .mul(vDepth);
    const localNormal = normalize(vec3(dHx.negate(), float(1.0), dHz.negate()));

    // Depth-based color tint + subtle shoreline highlight
    const shallowColor = color(0x2eb6ce);
    const deepColor = color(0x0d5c84);
    const foamColor = color(0xd8f3ff);
    const baseWater = mix(shallowColor, deepColor, smoothstep(0.05, 0.9, vDepth));
    const shoreBand = smoothstep(0.0, 0.08, vDepth).mul(float(1.0).sub(smoothstep(0.08, 0.24, vDepth)));

    const mat = new THREE.MeshStandardNodeMaterial({
      color: 0x147ca6,
      transparent: true,
      opacity: 0.8,
      roughness: 0.06,
      metalness: 0.30,
      side: THREE.DoubleSide,
    });
    mat.positionNode = vec3(px, positionGeometry.y.add(waveY), pz);
    mat.normalNode = transformNormalToView(localNormal);
    mat.colorNode = mix(baseWater, foamColor, shoreBand.mul(0.32));
    mat.opacityNode = mix(float(0.66), float(0.85), vDepth);
    return mat;
  }

  setSeaLevel(level) {
    this.seaLevel = level;
    this.mesh.position.y = level;
    this.updateDepthMap();
  }

  updateDepthMap() {
    const pos = this.geometry.attributes.position;
    const count = pos.count;
    if (!this._depthMap || this._depthMap.length !== count) {
      this._depthMap = new Float32Array(count);
      this._depthAttr = new THREE.BufferAttribute(this._depthMap, 1);
      this.geometry.setAttribute('aDepthMult', this._depthAttr);
    }

    let hasWater = false;
    for (let i = 0; i < count; i++) {
      const wx = pos.getX(i);
      const wz = pos.getZ(i);
      if (this.terrain) {
        const terrainH = this.terrain.getInterpolatedHeight(wx, wz);
        const depth = this.seaLevel - terrainH;
        if (depth <= 0) {
          this._depthMap[i] = 0.0;
        } else {
          hasWater = true;
          this._depthMap[i] = depth < 5 ? depth / 5 : 1.0;
        }
      } else {
        hasWater = true;
        this._depthMap[i] = 1.0;
      }
    }

    // Sub-grid safety check so narrow ponds/craters between water vertices still show water
    if (!hasWater && this.terrain && this.terrain.heightmap) {
      const hm = this.terrain.heightmap;
      const limit = this.seaLevel - 0.01;
      for (let i = 0; i < hm.length; i++) {
        if (hm[i] < limit) {
          hasWater = true;
          break;
        }
      }
    }

    this._depthAttr.needsUpdate = true;
    this._hasVisibleWater = hasWater;
    this.mesh.visible = hasWater;
  }

  /**
   * Get the wave height offset at a world position for the current time.
   * Returns a value to ADD to seaLevel.
   */
  getWaveHeight(wx, wz) {
    let rawHeight = Water.waveHeight(wx, wz, this._time);
    
    if (this.terrain) {
      const terrainH = this.terrain.getInterpolatedHeight(wx, wz);
      const depth = this.seaLevel - terrainH;
      
      let depthMultiplier = 1.0;
      if (depth <= 0) {
        depthMultiplier = 0.0;
      } else if (depth < 5) {
        // Fade waves out linearly as water gets shallower than 5 units
        depthMultiplier = depth / 5;
      }
      
      rawHeight *= depthMultiplier;
    }
    
    return rawHeight;
  }

  /**
   * Static wave function — can be used by any system.
   * Returns the Y offset (add to seaLevel for absolute height).
   */
  static waveHeight(wx, wz, time) {
    // Layer 1: Large rolling swells
    const w1 = Math.sin(wx * 0.05 + time * 0.45) *
               Math.cos(wz * 0.04 + time * 0.35) * 1.8;

    // Layer 2: Medium chop at an angle
    const w2 = Math.sin((wx * 0.09 + wz * 0.07) + time * 0.75) * 0.7;

    // Layer 3: Small ripples
    const w3 = Math.sin(wx * 0.18 + time * 1.15) *
               Math.cos(wz * 0.20 + time * 0.95) * 0.3;

    return w1 + w2 + w3;
  }

  update(dt) {
    if (!this._hasVisibleWater) return;
    this._time += dt;
    this._uTime.value = this._time;
  }
}

