/**
 * Shared natural snow accumulation and cliff/couloir rock-exposure calculation
 * used by both TerrainWorker (vertex colors) and Terrain (physics snow detection).
 */
export function computeNaturalSnow(h, seaLevel, snowPack, steepness, curvature) {
  const packFactor = snowPack / 100.0;

  // Base elevation where snow line starts (~10% lower snowline across slopes)
  const baseElevation = (seaLevel + 52) - (packFactor - 0.5) * 44.0;

  const flatness = Math.max(0, 1.0 - steepness * 2.0);

  // Ridges/crests (curvature < 0) only get wind-scoured if they are steep
  const windScour = curvature < 0 ? curvature * Math.min(1.0, steepness * 3.0) : curvature;

  // Concavity and flatness help snow accumulate lower in couloirs/valleys
  const score = flatness * 0.4 + windScour * 0.6;
  const effectiveHeight = h + score * 15.0;

  // Natural snow scales smoothly over a 15-unit transition zone
  const heightSnow = Math.min(1.0, Math.max(0, (effectiveHeight - baseElevation) / 15.0));

  // Protect summit caps and fill concave couloirs/chutes (curvature > 0) so skiable snow lines
  // stay continuous from peak tops down, while steep walls and convex ribs expose rock
  const convexRib = (curvature < 0 && steepness > 1.05)
    ? (-curvature * Math.min(1.0, (steepness - 1.05) * 1.1))
    : 0;
  const couloirSnowFill = Math.max(0, curvature) * 1.15;
  const rockExposure = steepness + convexRib * 0.38 - couloirSnowFill;
  const rockCliffStart = 1.75 + packFactor * 0.60;
  const cliffShed = Math.min(1.0, Math.max(0, (rockExposure - rockCliffStart) / 0.90));

  return heightSnow * (1.0 - cliffShed * 0.85);
}
