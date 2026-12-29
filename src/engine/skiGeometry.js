import * as THREE from 'three/webgpu';

/**
 * Build a smooth carving ski BufferGeometry with hourglass sidecut,
 * rounded tip/tail taper, subtle camber arch, tip/tail rocker, and flex thickness taper.
 */
export function buildRealisticSkiGeometry({
  length = 1.02,
  waistWidth = 0.068,
  tipWidth = 0.098,
  tailWidth = 0.088,
  thickness = 0.020,
  tipRise = 0.082,
  tailRise = 0.042,
  camber = 0.009,
  centerZ = 0.04,
  segments = 16,
} = {}) {
  const geo = new THREE.BoxGeometry(1, 1, 1, 1, 1, segments);
  const pos = geo.attributes.position;
  const halfLen = length * 0.5;

  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i); // -0.5..0.5
    const uy = pos.getY(i); // -0.5..0.5
    const uz = pos.getZ(i); // -0.5..0.5 (tail = -0.5, tip = +0.5)

    // Normalized position along ski: t in [-1, 1] (-1 = tail, 0 = waist, +1 = tip)
    const t = uz * 2;
    const absT = Math.abs(t);

    // Hourglass carving sidecut widening smoothly from waist to shovel/tail
    const flare = Math.pow(Math.min(1, absT / 0.82), 1.65);
    const maxW = t >= 0 ? tipWidth : tailWidth;
    let width = waistWidth + (maxW - waistWidth) * flare;

    // Rounded shovel tip and slightly rounded twin-tip tail
    if (t > 0.78) {
      const n = Math.min(1, (t - 0.78) / 0.22);
      width *= Math.max(0.18, Math.sqrt(Math.max(0, 1 - n * n * 0.96)));
    } else if (t < -0.84) {
      const n = Math.min(1, (-t - 0.84) / 0.16);
      width *= Math.max(0.32, Math.sqrt(Math.max(0, 1 - n * n * 0.88)));
    }

    // Smooth camber arch underfoot + rockered tip and tail curl
    let curveY = camber * Math.max(0, 1 - (absT / 0.62) ** 2);
    if (t > 0.58) {
      const rt = (t - 0.58) / 0.42;
      curveY += tipRise * rt * rt * (0.45 + 0.55 * rt);
    } else if (t < -0.66) {
      const rt = (-t - 0.66) / 0.34;
      curveY += tailRise * rt * rt;
    }

    // Thicker underfoot for torsional stiffness, thinner at tip/tail for flex
    const thickScale = 1.0 - 0.45 * Math.pow(absT, 1.4);
    const localThick = thickness * thickScale;

    pos.setXYZ(
      i,
      ux * width,
      curveY + uy * localThick,
      uz * length + centerZ
    );
  }

  geo.computeVertexNormals();
  return geo;
}
