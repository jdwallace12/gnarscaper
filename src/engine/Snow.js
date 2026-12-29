import * as THREE from 'three/webgpu';
import {
  uniform,
  attribute,
  positionGeometry,
  vec3,
  float,
  mod,
} from 'three/tsl';

/**
 * GPU-animated snow particle system.
 */
export class Snow {
  constructor(size = 400) {
    this.size = size;
    this.group = new THREE.Group();
    
    this.particleCount = 8000;
    this.geometry = new THREE.BufferGeometry();
    
    const positions = new Float32Array(this.particleCount * 3);
    const velocities = new Float32Array(this.particleCount * 3);
    
    for (let i = 0; i < this.particleCount; i++) {
        positions[i * 3 + 0] = (Math.random() - 0.5) * this.size;
        positions[i * 3 + 1] = Math.random() * 100; 
        positions[i * 3 + 2] = (Math.random() - 0.5) * this.size;
        
        velocities[i * 3 + 0] = (Math.random() - 0.5) * 2; 
        velocities[i * 3 + 1] = - (Math.random() * 5 + 5); 
        velocities[i * 3 + 2] = (Math.random() - 0.5) * 2;
    }
    
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('velocity', new THREE.BufferAttribute(velocities, 3));

    this._uTime = uniform(0);
    const vel = attribute('velocity', 'vec3');
    const wrappedY = mod(positionGeometry.y.add(vel.y.mul(this._uTime)).add(10.0), float(110.0)).sub(10.0);

    this.material = new THREE.PointsNodeMaterial({
        color: 0xffffff,
        size: 0.6,
        transparent: true,
        opacity: 0.8,
        sizeAttenuation: true
    });
    this.material.positionNode = vec3(positionGeometry.x, wrappedY, positionGeometry.z);

    this.mesh = new THREE.Points(this.geometry, this.material);
    this.group.add(this.mesh);
    this.group.visible = false;
    
    this.isSnowing = false;
  }

  toggle(isSnowing) {
    this.isSnowing = isSnowing;
    this.group.visible = isSnowing;
  }

  update(dt) {
    if (!this.isSnowing) return;
    this._uTime.value += dt;
  }
}
