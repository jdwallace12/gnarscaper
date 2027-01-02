import * as THREE from "three/webgpu";
import { Water } from "./Water.js";
import { Snowmobile } from "./Snowmobile.js";
import { ICONS } from "../ui/icons.js";
import { buildRealisticSkiGeometry } from "./skiGeometry.js";

/**
 * Player-controlled skier for 3rd-person ski mode.
 * Uses WASD/Arrows: A/D steer, W tucks (speed), S brakes.
 */
export class PlayerSkier {
  constructor(terrain) {
    this.terrain = terrain;
    this.mesh = null;
    this.group = new THREE.Group();

    // World position & velocity
    this.wx = 0;
    this.wz = 0;
    this.y = 0;
    this.vx = 0;
    this.vz = 0;
    this.vy = 0;
    this.speed = 0;
    this.heading = 0; // radians, direction the skier faces

    // State
    this.active = false;
    this.grounded = true;

    // Input state
    this._keys = {
      left: false,
      right: false,
      lookUp: false,
      lookDown: false,
      forward: false,
      brake: false,
      jump: false,
      paraglide: false,
      grab: false,
      avalanche: false,
    };
    this.paragliding = false;

    // Aerial Trick System State
    this.airSpinYaw = 0;
    this.airSpinPitch = 0;
    this.airGrabName = null;
    this.airGrabTime = 0;
    this.airTime = 0;
    this.onTrick = null;

    // Camera pitch (controlled by W/S)
    this.cameraPitch = 0; // radians, positive = look up

    // First-person view toggle & event callback
    this.firstPerson = false;
    this.onCameraViewChange = null;

    // 3rd-person camera angle presets (cycled with C key)
    this._cameraPresets = [
      {
        name: "Follow",
        icon: ICONS.videoCam,
        dist: 10.5,
        height: 9.5,
        lookY: 0.4,
        fov: 55,
        pitchMul: 5.0,
        lookPitchMul: 6.0,
      },
      {
        name: "Close",
        icon: ICONS.closeCam,
        dist: 5.0,
        height: 3.8,
        lookY: 0.6,
        fov: 62,
        pitchMul: 3.0,
        lookPitchMul: 4.0,
      },
      {
        name: "Cinematic",
        icon: ICONS.cinematic,
        dist: 18.0,
        height: 14.0,
        lookY: 0.2,
        fov: 48,
        pitchMul: 6.0,
        lookPitchMul: 7.0,
      },
      {
        name: "Top Down",
        icon: ICONS.topDown,
        dist: 2.0,
        height: 22.0,
        lookY: 0.0,
        fov: 50,
        pitchMul: 2.0,
        lookPitchMul: 1.0,
      },
      {
        name: "Low",
        icon: ICONS.lowCam,
        dist: 7.0,
        height: 2.2,
        lookY: 0.8,
        fov: 68,
        pitchMul: 2.5,
        lookPitchMul: 3.0,
      },
    ];
    this._cameraPresetIdx = 0;
    this.onCameraPresetChange = null;

    // Smooth height tracking (prevents Y-axis snapping/jitter)
    this._prevY = 0;

    // Previous state for visual interpolation
    this._prevWx = 0;
    this._prevWz = 0;
    this._prevY = 0;

    // Chairlift State
    this.state = "skiing"; // 'skiing', 'waiting', 'riding', 'snowmobile'
    this.targetLine = null;
    this.chair = null;
    this.targetStation = null;
    this._waitingTime = 0;
    this._chairLookYaw = 0; // Free-look yaw offset while on chairlift
    this._chairLookPitch = 0; // Free-look pitch while on chairlift

    // Snowmobile State
    this.snowmobile = null; // Active Snowmobile instance when riding
    this._nearbySnowmobile = null; // Snowmobile in range that can be mounted
    this._snowmobileRegistry = null; // Shared Snowmobiles registry (set by main.js)

    // Pre-allocated vectors (avoid GC micro-pauses from per-frame allocations)
    this._camPosVec = new THREE.Vector3();
    this._lookAtVec = new THREE.Vector3();
    this._camUpVec = new THREE.Vector3(0, 1, 0);
    this._fpLocalEye = new THREE.Vector3();
    this._fpEyeWorld = new THREE.Vector3();
    this._fpLocalFwd = new THREE.Vector3();
    this._fpLocalUp = new THREE.Vector3();
    this._fpWorldFwd = new THREE.Vector3();

    // Dual Ski Carving Trails (crisp sunken trench shadow grooves)
    this._trailMat = new THREE.LineBasicMaterial({
      color: 0x4a7298,
      transparent: true,
      opacity: 0.72,
    });
    this._maxTrailVerts = 40000;
    this._trailVertCount = 0;
    this._lastLeftPoint = null;
    this._lastRightPoint = null;
    this._trailsVisible = true;

    const leftGeo = new THREE.BufferGeometry();
    leftGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(this._maxTrailVerts * 3), 3),
    );
    leftGeo.setDrawRange(0, 0);
    this._leftTrail = new THREE.LineSegments(leftGeo, this._trailMat);
    this._leftTrail.frustumCulled = false;
    this.group.add(this._leftTrail);

    const rightGeo = new THREE.BufferGeometry();
    rightGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(this._maxTrailVerts * 3), 3),
    );
    rightGeo.setDrawRange(0, 0);
    this._rightTrail = new THREE.LineSegments(rightGeo, this._trailMat);
    this._rightTrail.frustumCulled = false;
    this.group.add(this._rightTrail);

    // Shared materials
    this._bodyMat = new THREE.MeshStandardMaterial({
      color: 0xff69b4,
      roughness: 0.6,
    }); // Pink jacket
    this._pantsMat = new THREE.MeshStandardMaterial({
      color: 0x1a1a2e,
      roughness: 0.7,
    });
    this._skinMat = new THREE.MeshStandardMaterial({
      color: 0xf4d4b0,
      roughness: 0.8,
    });
    this._skiMat = new THREE.MeshStandardMaterial({
      color: 0xffd700,
      roughness: 0.3,
      metalness: 0.2,
    }); // Yellow skis

    // Water splash particles (single InstancedMesh, 1 draw call)
    this.seaLevel = -1;
    this._splashParticles = [];
    this._splashMat = new THREE.MeshStandardMaterial({
      color: 0x4fc3f7,
      transparent: true,
      opacity: 0.7,
      roughness: 0.1,
      metalness: 0.3,
    });
    this._splashGeo = new THREE.SphereGeometry(0.06, 4, 4);
    this._splashPool = [];
    this._splashPoolSize = 80;
    this._splashTimer = 0;
    this._splashCursor = 0;
    this._splashIM = new THREE.InstancedMesh(
      this._splashGeo,
      this._splashMat,
      this._splashPoolSize,
    );
    this._splashIM.castShadow = false;
    this._splashIM.receiveShadow = false;
    this._splashIM.frustumCulled = false;
    this._splashIM.count = 0;
    this.group.add(this._splashIM);

    // Snow powder particles (single InstancedMesh, 1 draw call)
    this._snowGeo = new THREE.IcosahedronGeometry(0.14, 0);
    this._snowMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.36,
      roughness: 1.0,
      metalness: 0.0,
    });
    this._snowPool = [];
    this._snowPoolSize = 360;
    this._snowTimer = 0;
    this._snowCursor = 0;
    this._snowIM = new THREE.InstancedMesh(
      this._snowGeo,
      this._snowMat,
      this._snowPoolSize,
    );
    this._snowIM.castShadow = false;
    this._snowIM.receiveShadow = false;
    this._snowIM.frustumCulled = false;
    this._snowIM.count = 0;
    this.group.add(this._snowIM);

    this._particleDummy = new THREE.Object3D();

    this._onWater = false;
    this.water = null; // Reference to Water instance for wave surfing

    // Climbing state
    this.isClimbing = false;
    this.climbPhase = 0;
    this._climbWeight = 0.0;
    this._lastClimbStep = 0;

    // Steering & visual smoothing state
    this.angularVelocity = 0;
    this._steerInput = 0;
    this._lastAngularVel = 0;
    this._currentLean = 0;
    this._currentEdgeRoll = 0;
    this._tuckWeight = 0;
    this._brakeWeight = 0;
    this._kneeCompression = 0;
    this._currentSink = 0;
    this._powderDepth = 0;
    this._smoothLift = 0;
    this._sinking = false;
    this._sinkTimer = 0;

    this._torso = null;
    this._head = null;
    this._helmet = null;
    this._goggles = null;
    this._leftArm = null;
    this._rightArm = null;
    this._leftLeg = null;
    this._rightLeg = null;
    this._leftSki = null;
    this._rightSki = null;
    this._leftPole = null;
    this._rightPole = null;

    // Bind input handlers
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);

    // Extended keys for snowmobile
    this._keys.mount = false; // E key
  }

  /** Spawn the player skier at world position (wx, wz) facing downhill */
  spawn(wx, wz) {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.traverse((c) => {
        if (c.geometry) c.geometry.dispose();
      });
      this.mesh = null;
    }
    if (this._parachute) {
      this.group.remove(this._parachute);
      this._parachute.traverse((c) => {
        if (c.geometry) c.geometry.dispose();
      });
      this._parachute = null;
    }

    this.wx = wx;
    this.wz = wz;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.active = true;
    this._trailPoints = [];
    this.angularVelocity = 0;
    this._steerInput = 0;
    this._lastAngularVel = 0;
    this._currentLean = 0;
    this._currentEdgeRoll = 0;
    this._tuckWeight = 0;
    this._brakeWeight = 0;
    this._kneeCompression = 0;
    this._currentSink = 0;
    this._powderDepth = 0;
    this._smoothLift = 0;
    this._climbWeight = 0.0;
    this.isClimbing = false;
    this.climbPhase = 0;
    this._lastClimbStep = 0;
    this._onWater = false;
    this._sinking = false;
    this._sinkTimer = 0;
    this.paragliding = false;
    this.cameraPitch = 0;
    this.airSpinYaw = 0;
    this.airSpinPitch = 0;
    this.airGrabName = null;
    this.airGrabTime = 0;
    this.airTime = 0;
    this.state = "skiing";
    this.chair = null;
    this.targetLine = null;
    this.targetStation = null;
    this._waitingTime = 0;

    // Initialize smooth height at exact terrain height
    const rawH = this.terrain.getInterpolatedHeight(wx, wz);
    const h = isFinite(rawH) ? rawH : 0;
    this.y = h;
    this.vy = 0;
    this.grounded = true;
    this._prevWx = wx;
    this._prevWz = wz;
    this._prevY = h;

    // Build mesh
    this.mesh = this._buildSkier();
    this.mesh.position.set(wx, h + 0.15, wz);
    this.group.add(this.mesh);

    // Build Parachute attached directly to skier group container (stays aloft during tricks)
    this._parachute = this._buildParachute();
    this._parachute.position.set(wx, h + 0.15, wz);
    this.group.add(this._parachute);

    // Determine initial heading: face downhill using gradient
    const res = this.terrain.resolution;
    const size = this.terrain.size;
    const cellSize = size / (res - 1);
    const { gx, gz } = this.terrain.worldToGrid(wx, wz);
    const sampleR = 3;
    const hL = this.terrain.getHeight(Math.max(0, gx - sampleR), gz);
    const hR = this.terrain.getHeight(Math.min(res - 1, gx + sampleR), gz);
    const hU = this.terrain.getHeight(gx, Math.max(0, gz - sampleR));
    const hD = this.terrain.getHeight(gx, Math.min(res - 1, gz + sampleR));
    const gradX = (hR - hL) / (2 * sampleR * cellSize);
    const gradZ = (hD - hU) / (2 * sampleR * cellSize);
    const rawHeading = Math.atan2(-gradX, -gradZ); // face downhill
    this.heading = isFinite(rawHeading) ? rawHeading : 0;
    this.mesh.rotation.y = this.heading;

    // Reset touchdown anchors so a new run doesn't connect a line to previous run's end position
    this._lastLeftPoint = null;
    this._lastRightPoint = null;

    if (this._leftTrail) this._leftTrail.visible = this._trailsVisible;
    if (this._rightTrail) this._rightTrail.visible = this._trailsVisible;

    this._updateMeshVisibility();

    // Start listening for input
    window.addEventListener("keydown", this._onKeyDown);
    window.addEventListener("keyup", this._onKeyUp);
  }

  /** Toggle between 3rd-person chase camera and 1st-person POV */
  toggleCameraView() {
    this.firstPerson = !this.firstPerson;
    if (!this.firstPerson) {
      // Re-entering 3rd person: smoothly snap chase camera behind skier
      this.cameraHeading = this.heading;
      this._smoothCamY = undefined;
      this._smoothLookY = undefined;
      this._currentCamDist = undefined;
      this._currentCamHeightBonus = undefined;
    }
    this._updateMeshVisibility();
    if (this.onCameraViewChange) {
      this.onCameraViewChange(this.firstPerson);
    }
    return this.firstPerson;
  }

  /** Set first person camera mode explicitly */
  setCameraView(firstPerson) {
    if (this.firstPerson === !!firstPerson) return;
    this.firstPerson = !!firstPerson;
    if (!this.firstPerson) {
      this.cameraHeading = this.heading;
      this._smoothCamY = undefined;
      this._smoothLookY = undefined;
      this._currentCamDist = undefined;
      this._currentCamHeightBonus = undefined;
    }
    this._updateMeshVisibility();
    if (this.onCameraViewChange) {
      this.onCameraViewChange(this.firstPerson);
    }
  }

  /** Cycle to the next 3rd-person camera angle preset */
  cycleCameraPreset(direction = 1) {
    const len = this._cameraPresets.length;
    this._cameraPresetIdx =
      (((this._cameraPresetIdx + direction) % len) + len) % len;
    // Reset smooth tracking so the transition is clean
    this._smoothCamY = undefined;
    this._smoothLookY = undefined;
    this._currentCamDist = undefined;
    this._currentCamHeightBonus = undefined;
    if (this.onCameraPresetChange) {
      this.onCameraPresetChange(this.cameraPreset);
    }
    return this.cameraPreset;
  }

  /** Get the current 3rd-person camera preset */
  get cameraPreset() {
    return this._cameraPresets[this._cameraPresetIdx];
  }

  /** Update skier body part visibility for 1st vs 3rd person */
  _updateMeshVisibility() {
    if (!this.mesh) return;
    const fp = !!this.firstPerson;
    // In 1st person, hide head, helmet, goggles, torso, and arms to prevent near-plane clipping
    if (this._head) this._head.visible = !fp;
    if (this._helmet) this._helmet.visible = !fp;
    if (this._goggles) this._goggles.visible = !fp;
    if (this._torso) this._torso.visible = !fp;
    if (this._leftArm) this._leftArm.visible = !fp;
    if (this._rightArm) this._rightArm.visible = !fp;
    // Parachute visible only in 3rd person or aloft
    if (this._parachute) this._parachute.visible = !fp && this.paragliding;
  }

  /** Remove the player skier and clean up */
  despawn() {
    this.active = false;
    this._keys = {
      left: false,
      right: false,
      lookUp: false,
      lookDown: false,
      forward: false,
      brake: false,
      jump: false,
      paraglide: false,
      grab: false,
      mount: false,
      avalanche: false,
    };
    this.paragliding = false;

    // Despawn active snowmobile if player was riding one
    if (this.snowmobile) {
      this.snowmobile.riderMounted = false;
      this.snowmobile = null;
    }
    this._nearbySnowmobile = null;
    this.cameraPitch = 0;
    this.airSpinYaw = 0;
    this.airSpinPitch = 0;
    this.airGrabName = null;
    this.airGrabTime = 0;
    this.airTime = 0;

    // Reset chairlift state so re-entering doesn't resume a ride
    this.state = "skiing";
    this.chair = null;
    this.targetLine = null;
    this.targetStation = null;
    this._waitingTime = 0;

    // Reset climbing and smoothing state
    this.isClimbing = false;
    this.climbPhase = 0;
    this._climbWeight = 0.0;
    this._lastClimbStep = 0;
    this.angularVelocity = 0;
    this._steerInput = 0;
    this._lastAngularVel = 0;
    this._currentLean = 0;
    this._currentEdgeRoll = 0;
    this._tuckWeight = 0;
    this._brakeWeight = 0;
    this._kneeCompression = 0;
    this._currentSink = 0;
    this._powderDepth = 0;
    this._smoothLift = 0;
    this._sinking = false;
    this._sinkTimer = 0;

    this._torso = null;
    this._head = null;
    this._helmet = null;
    this._goggles = null;
    this._leftArm = null;
    this._rightArm = null;
    this._leftLeg = null;
    this._rightLeg = null;
    this._leftSki = null;
    this._rightSki = null;
    this._leftPole = null;
    this._rightPole = null;

    // Reset camera tracking state
    this.cameraHeading = undefined;
    this._smoothCamY = undefined;
    this._smoothLookY = undefined;
    this._smoothTravelX = undefined;
    this._smoothTravelZ = undefined;
    this._lastCamTrackX = undefined;
    this._lastCamTrackZ = undefined;

    window.removeEventListener("keydown", this._onKeyDown);
    window.removeEventListener("keyup", this._onKeyUp);

    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.traverse((c) => {
        if (c.geometry) c.geometry.dispose();
      });
      this.mesh = null;
    }
    if (this._parachute) {
      this.group.remove(this._parachute);
      this._parachute.traverse((c) => {
        if (c.geometry) c.geometry.dispose();
      });
      this._parachute = null;
    }

    // Trails persist in the world across runs; reset anchor so subsequent runs start fresh
    this._lastLeftPoint = null;
    this._lastRightPoint = null;

    // Reset splash particles
    for (const p of this._splashPool) p.active = false;
    this._splashIM.count = 0;
    this._splashParticles = [];

    // Reset snow particles
    for (const p of this._snowPool) p.active = false;
    this._snowIM.count = 0;

    this._onWater = false;
  }

  /**
   * @param {number} dt - physics delta time
   * @param {object} chairlifts - chairlift system instance
   */
  update(dt, chairlifts = null) {
    if (!this.active) return false;

    // State Machine
    if (this.state === "waiting") {
      return this._updateWaiting(dt);
    } else if (this.state === "riding") {
      return this._updateRiding(dt);
    } else if (this.state === "snowmobile") {
      return this._updateSnowmobile(dt);
    }

    this._prevWx = this.wx;
    this._prevWz = this.wz;
    this._prevY = this.y;

    const gravity = 22.0;
    const baseFriction = 0.99;
    const res = this.terrain.resolution;
    const size = this.terrain.size;

    // Grid bounds check
    const { gx, gz } = this.terrain.worldToGrid(this.wx, this.wz);
    if (gx <= 1 || gx >= res - 2 || gz <= 1 || gz >= res - 2) {
      this.active = false;
      return false;
    }

    // Chairlift Detection (only check if grounded and near a potential base)
    if (this.grounded && chairlifts) {
      this._checkChairliftBoarding(chairlifts);
    }

    // Snowmobile proximity + mount detection
    this._checkSnowmobileMount();

    // Handle E-key mount press
    if (this._keys.mount) {
      this._keys.mount = false; // consume
      if (this._nearbySnowmobile && this.state === "skiing" && this.grounded) {
        this._mountSnowmobile(this._nearbySnowmobile);
        return true;
      }
    }

    // Compute smoothed multi-radius terrain gradient so small bumps/spines don't jerk steering or momentum
    const cellSize = size / (res - 1);
    const r1 = 3;
    const hL1 = this.terrain.getHeight(Math.max(0, gx - r1), gz);
    const hR1 = this.terrain.getHeight(Math.min(res - 1, gx + r1), gz);
    const hU1 = this.terrain.getHeight(gx, Math.max(0, gz - r1));
    const hD1 = this.terrain.getHeight(gx, Math.min(res - 1, gz + r1));
    const gX1 = (hR1 - hL1) / (2 * r1 * cellSize);
    const gZ1 = (hD1 - hU1) / (2 * r1 * cellSize);

    const r2 = 6;
    const hL2 = this.terrain.getHeight(Math.max(0, gx - r2), gz);
    const hR2 = this.terrain.getHeight(Math.min(res - 1, gx + r2), gz);
    const hU2 = this.terrain.getHeight(gx, Math.max(0, gz - r2));
    const hD2 = this.terrain.getHeight(gx, Math.min(res - 1, gz + r2));
    const gX2 = (hR2 - hL2) / (2 * r2 * cellSize);
    const gZ2 = (hD2 - hU2) / (2 * r2 * cellSize);

    let gradX = gX1 * 0.55 + gX2 * 0.45;
    let gradZ = gZ1 * 0.55 + gZ2 * 0.45;

    // Check if we're over water BEFORE applying gravity/steering
    const rawTerrainH = this.terrain.getInterpolatedHeight(this.wx, this.wz);
    const overWater = rawTerrainH <= this.seaLevel;

    // Check if we are actually on snow using dynamic snow cover + snowpack depth
    const snowCover = this.terrain.getSnowCover(this.wx, this.wz);
    const isOnSnow = snowCover > 0.05;
    const packFactor =
      0.45 +
      Math.min(1.0, Math.max(0.0, (this.terrain.snowPack ?? 100) / 100)) * 0.55;
    const powderDepth = isOnSnow
      ? Math.min(1.0, Math.max(0.0, (snowCover - 0.05) / 0.8) * packFactor)
      : 0.0;
    this._powderDepth = powderDepth;

    // On water the surface is flat — zero out terrain gradient so the skier
    // doesn't get pushed around by the terrain shape underneath the water
    if (overWater && this.grounded) {
      gradX = 0;
      gradZ = 0;
    }

    // Soft-compress extreme cliff/spine gradients for momentum & steering so local features don't spin or stall the skier
    const rawGradMag = Math.hypot(gradX, gradZ);
    const effGradScale =
      rawGradMag > 1.35
        ? (1.35 + (rawGradMag - 1.35) * 0.25) / rawGradMag
        : 1.0;
    const effGradX = gradX * effGradScale;
    const effGradZ = gradZ * effGradScale;

    const slopeDot =
      Math.sin(this.heading) * gradX + Math.cos(this.heading) * gradZ;
    const forwardSpeed =
      this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading);

    // Transition to climbing mode only when slow and intentionally facing noticeably uphill (not mid-carve)
    if (
      this.grounded &&
      this._keys.forward &&
      slopeDot > 0.18 &&
      this.speed < 1.1 &&
      forwardSpeed < 0.8
    ) {
      this.isClimbing = true;
    }
    // Transition out of climbing mode:
    if (this.isClimbing) {
      if (!this._keys.forward || slopeDot <= 0.02 || !this.grounded) {
        this.isClimbing = false;
      }
    }

    if (this.isClimbing) {
      // Climbing Physics: Move slowly in heading direction
      const climbSpeed = isOnSnow ? 2.6 : 2.0;
      this.vx = Math.sin(this.heading) * climbSpeed;
      this.vz = Math.cos(this.heading) * climbSpeed;

      // Climbing steering: crisp, responsive turning
      const maxAngularVel = 3.0;
      const steerDir = (this._keys.left ? 1 : 0) - (this._keys.right ? 1 : 0);
      this._steerInput = steerDir;
      const targetAngVel = steerDir * maxAngularVel;
      const climbTurnRate = steerDir === 0 ? 20.0 : 18.0;
      this.angularVelocity +=
        (targetAngVel - this.angularVelocity) *
        (1 - Math.exp(-climbTurnRate * dt));
      this.angularVelocity = Math.max(
        -maxAngularVel,
        Math.min(maxAngularVel, this.angularVelocity),
      );
      this.heading += this.angularVelocity * dt;

      this.speed = climbSpeed;
      this.climbPhase = (this.climbPhase || 0) + dt * 10.0;

      // Trigger custom snow powder particles exactly when the skier's feet plant on each step
      const stepInterval = Math.PI;
      const currentStep = Math.floor(this.climbPhase / stepInterval);
      if (currentStep !== this._lastClimbStep) {
        this._lastClimbStep = currentStep;
        const footSide = currentStep % 2 === 0 ? 1 : -1;
        const sinH = Math.sin(this.heading);
        const cosH = Math.cos(this.heading);
        // foot world position
        const fx = this.wx + cosH * (footSide * 0.1) - sinH * 0.1;
        const fz = this.wz - sinH * (footSide * 0.1) - cosH * 0.1;

        // Emit snow puff
        for (let i = 0; i < 2; i++) {
          this._emitSnow(fx, this.y, fz);
        }
      }
    } else {
      // High-performance Downhill GS Carving Physics — protect forward momentum & prevent uphill spinouts
      const isBraking = this._keys.brake && this.grounded;
      const steerDir = (this._keys.left ? 1 : 0) - (this._keys.right ? 1 : 0);
      this._steerInput = steerDir;

      const sinHPre = Math.sin(this.heading);
      const cosHPre = Math.cos(this.heading);

      if (this.grounded && !(isBraking && !overWater && this.speed < 0.75)) {
        // Split slope gravity into along-ski and cross-ski so local uphill bumps don't stop forward momentum
        const rawSlopeFwd =
          (-effGradX * sinHPre - effGradZ * cosHPre) * gravity;
        const slopeFwd = rawSlopeFwd >= 0 ? rawSlopeFwd : rawSlopeFwd * 0.36;
        const slopeLat =
          (-effGradX * cosHPre + effGradZ * sinHPre) * gravity * 0.55;

        this.vx += (sinHPre * slopeFwd + cosHPre * slopeLat) * dt;
        this.vz += (cosHPre * slopeFwd - sinHPre * slopeLat) * dt;
      }

      this.speed = Math.sqrt(this.vx * this.vx + this.vz * this.vz);

      // Snappy steering with uphill-turn limiting while skiing so sharp turns don't crank uphill and spin out
      const baseMaxTurn = isBraking ? 4.6 : 4.0;
      const maxAngularVel = Math.max(
        2.6,
        baseMaxTurn - Math.min(this.speed * 0.04, 1.1),
      );
      let targetAngularVel = steerDir * maxAngularVel;

      const effMag = Math.hypot(effGradX, effGradZ);
      let uphillCos = 0;
      let dUphillDh = 0;
      if (
        this.grounded &&
        !overWater &&
        !this.paragliding &&
        effMag > 0.12 &&
        this.speed > 1.0 &&
        !isBraking
      ) {
        const normGX = effGradX / effMag;
        const normGZ = effGradZ / effMag;
        uphillCos = sinHPre * normGX + cosHPre * normGZ; // -1 downhill, 0 across, +1 uphill
        dUphillDh = cosHPre * normGX - sinHPre * normGZ; // >0 means +steerDir turns further uphill

        if (steerDir !== 0 && steerDir * dUphillDh > 0 && uphillCos > 0.08) {
          const uphillAllowance = Math.max(0, 1.0 - (uphillCos - 0.08) / 0.26);
          targetAngularVel *= uphillAllowance * uphillAllowance;
        }
      }

      const isReversing =
        steerDir !== 0 &&
        Math.sign(this.angularVelocity) !== 0 &&
        Math.sign(this.angularVelocity) !== steerDir;
      const turnResponseRate =
        steerDir === 0 ? 22.0 : isReversing ? 30.0 : 18.0;
      this.angularVelocity +=
        (targetAngularVel - this.angularVelocity) *
        (1 - Math.exp(-turnResponseRate * dt));
      this.angularVelocity = Math.max(
        -maxAngularVel,
        Math.min(maxAngularVel, this.angularVelocity),
      );

      // Track edge turn transitions for "carve pop" rebound acceleration
      const prevSteerDir = Math.sign(this._lastAngularVel || 0);
      const currSteerDir = Math.sign(this.angularVelocity);
      if (
        !isBraking &&
        prevSteerDir !== 0 &&
        currSteerDir !== 0 &&
        prevSteerDir !== currSteerDir &&
        this.grounded &&
        isOnSnow
      ) {
        // Edge switch rebound acceleration
        const popBoost = Math.min(this.speed * 0.12, 3.0);
        this.vx += Math.sin(this.heading) * popBoost;
        this.vz += Math.cos(this.heading) * popBoost;
      }
      this._lastAngularVel = this.angularVelocity;

      this.heading += this.angularVelocity * dt;

      // Gently guide heading back out if pushed too far uphill (> ~21 deg) so skier never stalls into a spinout
      if (uphillCos > 0.36 && Math.abs(dUphillDh) > 0.01) {
        this.heading +=
          Math.sign(-dUphillDh) * Math.min(0.9, (uphillCos - 0.36) * 2.4) * dt;
      }

      // Subtle downhill alignment only when coasting without overriding player line
      if (
        steerDir === 0 &&
        !this._keys.brake &&
        !overWater &&
        !this.paragliding &&
        this.speed > 2.0
      ) {
        if (effMag > 0.02) {
          const fallHeading = Math.atan2(-effGradX, -effGradZ);
          let fallDiff = fallHeading - this.heading;
          while (fallDiff < -Math.PI) fallDiff += Math.PI * 2;
          while (fallDiff > Math.PI) fallDiff -= Math.PI * 2;
          const alignStrength = Math.min(effMag * 0.42, 0.22);
          this.heading += fallDiff * alignStrength * dt;
        }
      }

      // Edge Carving Grip: convert lateral slip cleanly into forward carving velocity along ski edge.
      // Deeper powder feels silkier/surfier and always channels carved momentum forward rather than reversing.
      if (this.speed > 0.1 && this.grounded && !overWater) {
        const sinH = Math.sin(this.heading);
        const cosH = Math.cos(this.heading);

        // Forward and lateral components of velocity relative to ski heading
        const vFwd = this.vx * sinH + this.vz * cosH;
        const vLat = this.vx * cosH - this.vz * sinH; // perpendicular to heading

        // Softer lateral bite in deep powder lets turns smear smoothly before hooking up
        const edgeGripRate = isOnSnow
          ? THREE.MathUtils.lerp(24.0, 15.0, powderDepth)
          : 14.0;
        const newVLat = vLat * Math.exp(-edgeGripRate * dt);
        const carveEfficiency = 0.55 - 0.22 * powderDepth;
        const latEnergyTransferred = isBraking
          ? 0
          : (Math.abs(vLat) - Math.abs(newVLat)) * carveEfficiency;
        const powderSlashSlow = isBraking
          ? 0
          : Math.min(0.32, Math.abs(vLat) * powderDepth * 0.18) * dt;
        const baseFwd = isBraking ? vFwd : Math.max(0, vFwd);
        const newVFwd =
          baseFwd * (1.0 - powderSlashSlow) + latEnergyTransferred;

        // Reconstruct velocity from carved forward and damped lateral vectors
        this.vx = newVFwd * sinH + newVLat * cosH;
        this.vz = newVFwd * cosH - newVLat * sinH;
      }

      // Forward push & GS Tuck (W or ArrowUp) — skiing on ground only (paraglider handles its own thrust)
      if (this._keys.forward && !this.paragliding) {
        const pushForce = this.grounded && !isOnSnow ? 10.0 : 15.0;
        this.vx += Math.sin(this.heading) * pushForce * dt;
        this.vz += Math.cos(this.heading) * pushForce * dt;
      }
    }

    // Camera pitch (W/S keys)
    const pitchSpeed = 1.5; // radians/sec
    if (this._keys.lookUp)
      this.cameraPitch = Math.min(this.cameraPitch + pitchSpeed * dt, 1.5);
    if (this._keys.lookDown)
      this.cameraPitch = Math.max(this.cameraPitch - pitchSpeed * dt, -1.0);
    // Gently return to neutral when not pressing
    if (!this._keys.lookUp && !this._keys.lookDown) {
      this.cameraPitch *= 0.92;
    }

    // Aerodynamic Drag & Speed Cap (for ground skiing & normal jumps; paraglider manages its own speed)
    if (!this.paragliding) {
      const isTucking =
        this._keys.lookUp || (this._keys.forward && this.grounded);
      const maxTopSpeed = isTucking ? 20.0 : 16.0;

      let friction = baseFriction;
      if (this._keys.brake && this.grounded && !overWater) {
        // Crisp hockey-stop / edge-set brake: strong exponential drag + linear decel overpowers steep slopes
        const expBrake = Math.exp(-5.5 * dt);
        this.vx *= expBrake;
        this.vz *= expBrake;
        const curSpd = Math.sqrt(this.vx * this.vx + this.vz * this.vz);
        const linearBrake = (isOnSnow ? 38.0 : 30.0) * dt;
        if (curSpd <= linearBrake || curSpd < 0.75) {
          // Hold edge firmly at complete stop even on slopes
          this.vx = 0;
          this.vz = 0;
        } else {
          const scale = (curSpd - linearBrake) / curSpd;
          this.vx *= scale;
          this.vz *= scale;
        }
        friction = 1.0;
      } else if (this._keys.brake) {
        friction = 0.88;
      } else {
        // Progressive aerodynamic drag scaling as speed approaches top limit
        if (this.speed > 8.0) {
          const speedRatio = Math.min(1.4, this.speed / maxTopSpeed);
          const dragFactor = 1.0 - speedRatio * speedRatio * 0.035;
          friction *= Math.max(0.94, dragFactor);
        }
      }

      if (this.grounded && !overWater && !isOnSnow && !this._keys.brake) {
        friction *= 0.985; // Slightly higher friction on grass/dirt/rock
      } else if (
        this.grounded &&
        !overWater &&
        isOnSnow &&
        !this._keys.brake &&
        powderDepth > 0.05
      ) {
        // Gentle plush resistance through deep snow (more noticeable at slow traverse speeds, planes smoothly at speed)
        const planeBonus = Math.min(1.0, this.speed / 14.0);
        const snowDrag = powderDepth * (0.0028 - planeBonus * 0.0011);
        friction *= 1.0 - snowDrag;
      }

      this.vx *= friction;
      this.vz *= friction;
      this.speed = Math.sqrt(this.vx * this.vx + this.vz * this.vz);

      // Hard top speed clamp (100 mph absolute ceiling in GS tuck)
      if (this.speed > maxTopSpeed) {
        const clampRatio = maxTopSpeed / this.speed;
        this.vx *= clampRatio;
        this.vz *= clampRatio;
        this.speed = maxTopSpeed;
      }
    }

    // Move
    this.wx += this.vx * dt;
    this.wz += this.vz * dt;

    // Terrain height at new position (re-sample after movement)
    const rawTerrainH2 = this.terrain.getInterpolatedHeight(this.wx, this.wz);

    // Wave height at skier position (if water system is available)
    const waveOffset = this.water
      ? this.water.getWaveHeight(this.wx, this.wz)
      : 0;
    const waveH = this.seaLevel + waveOffset;

    // Deep snow powder sinking & speed-planing ("float") calculation
    if (this.grounded && !overWater && isOnSnow) {
      const planeFloat = Math.min(1.0, this.speed / 16.0) * 0.42;
      const brakeDig = this._keys.brake ? 0.025 * powderDepth : 0;
      const maxSink = 0.135;
      const sinkTarget =
        maxSink * powderDepth * (1.0 - planeFloat) +
        brakeDig +
        (this._kneeCompression || 0) * 0.14 * powderDepth;
      const sinkRate = 1.0 - Math.exp(-8.5 * dt);
      this._currentSink =
        (this._currentSink || 0) +
        (sinkTarget - (this._currentSink || 0)) * sinkRate;
    } else {
      this._currentSink = (this._currentSink || 0) * Math.exp(-10.0 * dt);
    }

    const terrainH = Math.max(rawTerrainH2, overWater ? waveH : -Infinity);
    const effectiveGroundY = terrainH - (this._currentSink || 0);

    // Water detection: terrain at or below sea level means we're on water
    this._onWater = this.grounded && rawTerrainH2 <= this.seaLevel;

    // Water Planing & Slow Sinking Mechanics:
    // Lowers sink threshold to 8 mph (speed * 5.0 = mph, so 8 mph = 1.6 internal speed)
    const sinkThreshold = 8.0 / 5.0;

    if (this._onWater && this.grounded) {
      if (this.speed < sinkThreshold) {
        // Slow speed on water — start or continue slow sinking!
        this._sinking = true;
        this._sinkTimer = (this._sinkTimer || 0) + dt;

        // Gently decelerate
        this.vx *= 0.96;
        this.vz *= 0.96;
        this.speed = Math.sqrt(this.vx * this.vx + this.vz * this.vz);

        // Sink below water surface over 2.5 seconds
        const sinkT = Math.min(1.0, this._sinkTimer / 2.5); // 0→1 over 2.5s
        this.y = waveH - sinkT * sinkT * 1.5;

        // Despawn if submerged after 2.5 seconds
        if (this._sinkTimer > 2.5) {
          this.active = false;
          return false;
        }

        // Emit splash bubbles while sinking
        this._splashTimer += dt;
        if (this._splashTimer >= 0.08) {
          this._splashTimer -= 0.08;
          this._emitSplash(this.wx, waveH, this.wz);
        }
      } else {
        // Planing on water with full control!
        this._sinking = false;
        this._sinkTimer = 0;

        // Light water drag
        const waterDrag = 0.997;
        this.vx *= waterDrag;
        this.vz *= waterDrag;
        this.speed = Math.sqrt(this.vx * this.vx + this.vz * this.vz);

        // Emit water splash particles behind skis
        this._splashTimer += dt;
        const emitInterval = Math.max(0.01, 0.06 - this.speed * 0.003);
        while (this._splashTimer >= emitInterval) {
          this._splashTimer -= emitInterval;
          const count = this.speed > 5 ? 3 : this.speed > 2 ? 2 : 1;
          for (let i = 0; i < count; i++) {
            this._emitSplash(this.wx, waveH, this.wz);
          }
        }
      }
    } else {
      this._splashTimer = 0;
      this._sinking = false;
      this._sinkTimer = 0;
    }

    if (this.grounded && this.speed > 0.8 && isOnSnow) {
      // Emit lush billowy powder plumes scaled by snow depth, carve angle, speed, and braking
      this._snowTimer += dt;
      const carveIntensity = Math.min(
        1.0,
        Math.abs(this.angularVelocity) / 2.8,
      );
      const emitInterval = this._keys.brake
        ? 0.011
        : Math.max(0.012, 0.026 - powderDepth * 0.008 - carveIntensity * 0.006);
      while (this._snowTimer >= emitInterval) {
        this._snowTimer -= emitInterval;
        const baseCount = this._keys.brake
          ? 4
          : carveIntensity > 0.35 || this.speed > 7.5
            ? 3
            : 2;
        const count = powderDepth > 0.55 ? baseCount + 1 : baseCount;
        for (let i = 0; i < count; i++) {
          this._emitSnow(this.wx, terrainH, this.wz, powderDepth);
        }
      }
    } else {
      this._snowTimer = 0;
    }

    if (this.grounded) {
      this.paragliding = false; // Reset paragliding on the ground
      // Manual Jump
      if (this._keys.jump) {
        this.grounded = false;
        // Launch with upward velocity for an intentional jump
        const slopeVy = Math.max((effectiveGroundY - this.y) / dt, 0);
        this.vy = slopeVy + 6.0;
        this._keys.jump = false; // Consume the jump press
      } else {
        // Calculate where physics would put us if we went airborne this frame
        const ballisticVy = this.vy - gravity * dt;
        const ballisticY = this.y + ballisticVy * dt;

        // Skier only catches air over significant terrain drop-offs/cliffs or steep crests (prevents micro-bouncing)
        const terrainDrop = ballisticY - effectiveGroundY;
        if (terrainDrop > 0.65 && this.speed > 6.0) {
          this.grounded = false;
          this.vy = ballisticVy;
          this.y = ballisticY;
        } else {
          // Plush powder suspension dampens harsh upward bump kicks while keeping contact smooth
          const upKick = effectiveGroundY - this.y;
          if (upKick > 0.02 && powderDepth > 0.15) {
            this._kneeCompression = Math.min(
              0.18,
              (this._kneeCompression || 0) + upKick * 0.16 * powderDepth,
            );
            if (upKick > 0.08) {
              this._emitSnow(this.wx, terrainH, this.wz, powderDepth);
            }
          }
          const targetVy = upKick / dt;
          const suspLerp = isOnSnow
            ? THREE.MathUtils.lerp(0.35, 0.22, powderDepth)
            : 0.35;
          this.vy = THREE.MathUtils.lerp(
            this.vy,
            Math.min(targetVy, 6.0),
            suspLerp,
          );
          this.y =
            upKick > 0 && powderDepth > 0.25
              ? this.y + upKick * THREE.MathUtils.lerp(1.0, 0.8, powderDepth)
              : effectiveGroundY;
        }
      }
    } else {
      // Air physics
      if (this.state === "riding" || this.state === "waiting") {
        this.paragliding = false;
      }

      if (this.paragliding) {
        // Paraglider Physics — smooth, effortless cross-map glide & peak crossing with controlled updraft
        const chuteGravity = 0.28;
        this.vy -= chuteGravity * dt;

        // Crisp air steering
        const airTurnSpeed = 4.2;
        this._steerInput =
          (this._keys.left ? 1 : 0) - (this._keys.right ? 1 : 0);
        if (this._keys.left) this.heading += airTurnSpeed * dt;
        if (this._keys.right) this.heading -= airTurnSpeed * dt;

        const sinH = Math.sin(this.heading);
        const cosH = Math.cos(this.heading);
        const isFlyingFast = this._keys.forward || this._keys.lookUp;
        const isFlaring =
          (this._keys.brake || this._keys.lookDown) && !this._keys.grab;

        // Smooth airspeed control for gliding easily across the whole mountain range
        const targetAirSpeed = isFlaring ? 12.0 : isFlyingFast ? 36.0 : 24.0;
        const curHorizSpeed = Math.sqrt(this.vx * this.vx + this.vz * this.vz);
        const nextHorizSpeed =
          curHorizSpeed +
          (targetAirSpeed - curHorizSpeed) * (1 - Math.exp(-4.5 * dt));

        // Steer horizontal velocity smoothly along canopy heading
        const desiredVx = sinH * nextHorizSpeed;
        const desiredVz = cosH * nextHorizSpeed;
        const alignBlend = 1 - Math.exp(-8.0 * dt);
        this.vx += (desiredVx - this.vx) * alignBlend;
        this.vz += (desiredVz - this.vz) * alignBlend;
        this.speed = Math.sqrt(this.vx * this.vx + this.vz * this.vz);

        // Look ahead along flight path so we climb smoothly over ridges & peaks without ballooning
        const aheadH1 = this.terrain.getInterpolatedHeight(
          this.wx + sinH * 10.0,
          this.wz + cosH * 10.0,
        );
        const aheadH2 = this.terrain.getInterpolatedHeight(
          this.wx + sinH * 22.0,
          this.wz + cosH * 22.0,
        );
        const maxAheadH = Math.max(
          terrainH,
          isFinite(aheadH1) ? aheadH1 : terrainH,
          isFinite(aheadH2) ? aheadH2 : terrainH,
        );

        // Positive when flying UPHILL toward rising terrain
        const uphillFlow = this.vx * gradX + this.vz * gradZ;
        const heightAboveGround = this.y - terrainH;

        let targetLiftVy = 0;
        if (isFlaring) {
          // Flare / brake to descend smoothly onto a target peak or slope
          targetLiftVy = -6.5;
        } else {
          // Subtle, capped ridge updraft only when hugging rising slopes uphill
          if (uphillFlow > 0 && heightAboveGround < 16.0) {
            const proximity = 1.0 - heightAboveGround / 16.0;
            const rawLift = Math.min(2.8, uphillFlow * 0.14) * proximity;
            this._smoothLift = (this._smoothLift || 0) * 0.85 + rawLift * 0.15;
            targetLiftVy += this._smoothLift;
          } else {
            this._smoothLift = (this._smoothLift || 0) * 0.85;
          }

          // Terrain-clearance glide assist: lift smoothly just enough to clear rising crests & peaks
          const desiredClearance = isFlyingFast ? 9.0 : 5.5;
          const clearanceNeeded = maxAheadH + desiredClearance - this.y;
          if (clearanceNeeded > 0) {
            targetLiftVy = Math.max(
              targetLiftVy,
              Math.min(isFlyingFast ? 14.0 : 9.5, clearanceNeeded * 1.4),
            );
          } else if (isFlyingFast) {
            // Holding W gives steady gentle climb so you can traverse over high peaks smoothly
            targetLiftVy = Math.max(targetLiftVy, 3.2);
          }
        }

        if (targetLiftVy > 0) {
          this.vy += (targetLiftVy - this.vy) * (1 - Math.exp(-5.0 * dt));
        } else if (isFlaring) {
          this.vy += (targetLiftVy - this.vy) * (1 - Math.exp(-4.0 * dt));
        } else {
          // Gentle sink over open valleys & downslopes; damp leftover climb quickly after passing peaks
          if (this.vy < -1.8) {
            this.vy += (-1.8 - this.vy) * (1 - Math.exp(-3.0 * dt));
          } else if (this.vy > 1.2) {
            this.vy *= Math.exp(-2.8 * dt);
          }
        }

        // Aerial Tricks while Paragliding (Freestyle Speedriding / Acro Flight)
        this.airTime = (this.airTime || 0) + dt;

        const spinSpeed = 7.5;
        const flipSpeed = 6.2;

        if (this._keys.grab) {
          if (this._keys.left)
            this.airSpinYaw = (this.airSpinYaw || 0) + spinSpeed * dt;
          if (this._keys.right)
            this.airSpinYaw = (this.airSpinYaw || 0) - spinSpeed * dt;
          if (this._keys.forward || this._keys.lookUp)
            this.airSpinPitch = (this.airSpinPitch || 0) + flipSpeed * dt;
          if (this._keys.brake || this._keys.lookDown)
            this.airSpinPitch = (this.airSpinPitch || 0) - flipSpeed * dt;

          if (this._keys.left) {
            this.airGrabName = "MUTE";
          } else if (this._keys.right) {
            this.airGrabName = "SAFETY";
          } else if (this._keys.forward || this._keys.lookUp) {
            this.airGrabName = "TAIL";
          } else if (this._keys.brake || this._keys.lookDown) {
            this.airGrabName = "JAPAN";
          } else {
            this.airGrabName = "METHOD";
          }
          this.airGrabTime = (this.airGrabTime || 0) + dt;
        } else {
          // Smoothly realign skier under canopy when not holding grab
          if (this.airSpinYaw) {
            this.airSpinYaw *= Math.pow(0.01, dt);
            if (Math.abs(this.airSpinYaw) < 0.01) this.airSpinYaw = 0;
          }
          if (this.airSpinPitch) {
            this.airSpinPitch *= Math.pow(0.01, dt);
            if (Math.abs(this.airSpinPitch) < 0.01) this.airSpinPitch = 0;
          }
          this.airGrabName = null;
          this.airGrabTime = 0;
        }
      } else {
        // Normal falling physics & Aerial Tricks
        this.vy -= gravity * dt;

        this.airTime = (this.airTime || 0) + dt;

        // Spins (Yaw: 360 / 720 / 1080)
        const spinSpeed = 7.5; // rad/sec (~430 deg/sec)
        if (this._keys.left)
          this.airSpinYaw = (this.airSpinYaw || 0) + spinSpeed * dt;
        if (this._keys.right)
          this.airSpinYaw = (this.airSpinYaw || 0) - spinSpeed * dt;

        // Flips (Pitch: Backflip / Frontflip)
        const flipSpeed = 6.2; // rad/sec (~355 deg/sec)
        if (this._keys.forward || this._keys.lookUp)
          this.airSpinPitch = (this.airSpinPitch || 0) + flipSpeed * dt;
        if (this._keys.brake || this._keys.lookDown)
          this.airSpinPitch = (this.airSpinPitch || 0) - flipSpeed * dt;

        // Air Grabs
        if (this._keys.grab) {
          if (this._keys.left) {
            this.airGrabName = "MUTE";
          } else if (this._keys.right) {
            this.airGrabName = "SAFETY";
          } else if (this._keys.forward || this._keys.lookUp) {
            this.airGrabName = "TAIL";
          } else if (this._keys.brake || this._keys.lookDown) {
            this.airGrabName = "JAPAN";
          } else {
            this.airGrabName = "METHOD";
          }
          this.airGrabTime = (this.airGrabTime || 0) + dt;
        } else {
          this.airGrabName = null;
          this.airGrabTime = 0;
        }
      }

      this.y += this.vy * dt;

      // Landing check with snow force absorption & knee compression
      if (this.y <= terrainH) {
        const impactSpeed = -this.vy; // downward vertical impact velocity
        this.y = terrainH;
        this.vy = 0;

        this.grounded = true;
        this.paragliding = false;

        // Reset air trick state
        this.airSpinYaw = 0;
        this.airSpinPitch = 0;
        this.airGrabName = null;
        this.airGrabTime = 0;
        this.airTime = 0;

        if (impactSpeed > 0.5) {
          // Snow and knees absorb vertical landing force
          this._kneeCompression = Math.min(
            0.28,
            impactSpeed * 0.015 + (this._kneeCompression || 0),
          );

          if (isOnSnow) {
            // Soft deep powder spray burst proportional to impact force & depth
            const sprayCount = Math.min(
              18,
              Math.floor(impactSpeed * (0.55 + powderDepth * 0.6)),
            );
            for (let i = 0; i < sprayCount; i++) {
              this._emitSnow(this.wx, terrainH, this.wz, powderDepth);
            }
            // Deep powder cushions & absorbs vertical shock smoothly
            if (impactSpeed > 4.0) {
              const absorbStrength = 0.011 + powderDepth * 0.01;
              const absorbRatio = Math.max(
                0.76,
                1.0 - (impactSpeed - 4.0) * absorbStrength,
              );
              this.vx *= absorbRatio;
              this.vz *= absorbRatio;
              this.speed *= absorbRatio;
            }
          }
        }
      }
    }

    // Snowmobile update (physics) — idle (non-mounted) ones are handled by Snowmobiles manager
    // Nothing extra needed here since Snowmobiles.update() covers them.

    return true;
  }

  // ---- Snowmobile helpers ----

  /** Register the shared Snowmobiles manager so player can access world snowmobiles */
  setSnowmobileRegistry(registry) {
    this._snowmobileRegistry = registry;
  }

  /** Spawn a new snowmobile slightly ahead of the player via the shared registry */
  spawnSnowmobileNearby() {
    if (this.state !== "skiing") return;
    const registry = this._snowmobileRegistry;
    if (!registry) return;
    const spawnX = this.wx + Math.sin(this.heading) * 4.0;
    const spawnZ = this.wz + Math.cos(this.heading) * 4.0;
    return registry.place(spawnX, spawnZ, this.heading);
  }

  /** Check if a snowmobile is close enough to mount */
  _checkSnowmobileMount() {
    if (this.state !== "skiing") {
      this._nearbySnowmobile = null;
      return;
    }
    const list = this._snowmobileRegistry
      ? this._snowmobileRegistry.snowmobiles
      : [];
    let closest = null;
    let closestDist = 3.5; // mount radius
    for (const sno of list) {
      if (!sno.active || sno.riderMounted) continue;
      const d = sno.distanceTo(this.wx, this.wz);
      if (d < closestDist) {
        closestDist = d;
        closest = sno;
      }
    }
    this._nearbySnowmobile = closest;
  }

  /** Mount a snowmobile — transition to 'snowmobile' state */
  _mountSnowmobile(sno) {
    this.snowmobile = sno;
    sno.riderMounted = true;
    sno.heading = this.heading;
    this.state = "snowmobile";
    this.vx = 0;
    this.vz = 0;
    this.vy = 0;
    this.speed = 0;
    this.grounded = false;
    this.isClimbing = false;
    this.paragliding = false;
    this._nearbySnowmobile = null;
  }

  /** Dismount snowmobile — player leaps off and returns to skiing mid-air */
  _dismountSnowmobile(jump = false) {
    const sno = this.snowmobile;
    if (!sno) {
      this.state = "skiing";
      return;
    }

    const launch = sno.getLaunchVelocity();
    sno.riderMounted = false;
    // Give snowmobile momentum to coast away
    sno.vx = sno.vx * 0.5;
    sno.vz = sno.vz * 0.5;

    this.snowmobile = null;
    this.state = "skiing";
    this.grounded = false;
    this.paragliding = false;

    // Teleport player to rider position
    const rp = sno.getRiderPosition();
    this.wx = rp.x;
    this.wz = rp.z;
    this.y = rp.y;

    // Apply launch physics — big air!
    this.vx = launch.vx;
    this.vz = launch.vz;
    this.vy = jump ? launch.vy : Math.max(launch.vy * 0.4, 3.0);
    this.heading = launch.heading;
    this.speed = Math.sqrt(this.vx * this.vx + this.vz * this.vz);

    // Reset air tricks
    this.airSpinYaw = 0;
    this.airSpinPitch = 0;
    this.airGrabName = null;
    this.airGrabTime = 0;
    this.airTime = 0;
  }

  /** Physics update loop while riding the snowmobile */
  _updateSnowmobile(dt) {
    const sno = this.snowmobile;
    if (!sno || !sno.active) {
      this.state = "skiing";
      this.grounded = true;
      return true;
    }

    this._prevWx = this.wx;
    this._prevWz = this.wz;
    this._prevY = this.y;

    // Space bar = dramatic jump off!
    if (this._keys.jump) {
      this._keys.jump = false;
      this._dismountSnowmobile(true);
      return true;
    }

    // E key = calm dismount
    if (this._keys.mount) {
      this._keys.mount = false;
      this._dismountSnowmobile(false);
      return true;
    }

    // Drive the snowmobile with player inputs
    sno.update(dt, this._keys);

    // Sync player position to snowmobile
    const rp = sno.getRiderPosition();
    this.wx = rp.x;
    this.wz = rp.z;
    this.y = rp.y;
    this.heading = sno.heading;
    this.speed = sno.speed;
    this.vx = sno.vx;
    this.vz = sno.vz;
    this.vy = sno.vy;
    this.grounded = sno.grounded;

    return true;
  }

  _checkChairliftBoarding(chairlifts) {
    if (!this.grounded || this.state !== "skiing") return;
    for (const line of chairlifts.lines) {
      const base =
        line.baseStation || (line.p1.y < line.p2.y ? line.p1 : line.p2);
      const trackOffset = line.trackOffset || 0.75;
      const loadX = base.x + (line.vx || 0) * trackOffset;
      const loadZ = base.z + (line.vz || 0) * trackOffset;

      const dx = loadX - this.wx;
      const dz = loadZ - this.wz;
      const distSq = dx * dx + dz * dz;
      // Tight boarding radius — player must walk up to the actual load point
      const boardRadius =
        line.type === "tram" ? 3.5 : line.type === "gondola" ? 2.8 : 2.2;

      if (distSq < boardRadius * boardRadius) {
        this.state = "waiting";
        this.targetStation = base;
        this.targetLine = line;
        this.vx = 0;
        this.vz = 0;
        this.vy = 0;
        this.speed = 0;
        this.isClimbing = false;
        this._waitingTime = 0;
        break;
      }
    }
  }

  _updateWaiting(dt) {
    this.paragliding = false;
    this._prevWx = this.wx;
    this._prevWz = this.wz;
    this._prevY = this.y;

    if (!this.targetLine) {
      this.state = "skiing";
      return true;
    }

    const line = this.targetLine;
    const base = line.baseStation || line.p1;
    const trackOffset = line.trackOffset || 0.75;
    const loadX = base.x + (line.vx || 0) * trackOffset;
    const loadZ = base.z + (line.vz || 0) * trackOffset;

    // Smoothly guide skier to the exact chair loading spot facing uphill
    this.wx = THREE.MathUtils.lerp(this.wx, loadX, 0.15);
    this.wz = THREE.MathUtils.lerp(this.wz, loadZ, 0.15);
    this.y = this.terrain.getInterpolatedHeight(this.wx, this.wz);
    this.heading =
      line.yawUphill !== undefined
        ? line.yawUphill
        : Math.atan2(line.dx, line.dz);
    this.vx = 0;
    this.vz = 0;
    this.vy = 0;
    this.speed = 0;

    this._waitingTime += dt;

    // Board only when a chair physically arrives at the base loading line
    for (const chair of line.chairs) {
      const isAtBase =
        (chair.progress >= 0.0 && chair.progress <= 0.035) ||
        chair.progress >= 0.985;
      if (isAtBase) {
        const cp = chair.mesh.position;
        const dChair = Math.sqrt((cp.x - this.wx) ** 2 + (cp.z - this.wz) ** 2);
        if (dChair < 1.8 || this._waitingTime > 4.5) {
          this.state = "riding";
          this.chair = chair;
          this.grounded = false;
          this.isClimbing = false;
          this._waitingTime = 0;
          break;
        }
      }
    }
    return true;
  }

  _updateRiding(dt) {
    this.paragliding = false;
    this.grounded = false;
    this.isClimbing = false;
    this._prevWx = this.wx;
    this._prevWz = this.wz;
    this._prevY = this.y;

    // Follow the chair/tram cabin mesh
    if (!this.chair || !this.chair.mesh || !this.targetLine) {
      this.state = "skiing";
      this.chair = null;
      this.grounded = true;
      this._chairLookYaw = 0;
      this._chairLookPitch = 0;
      return true;
    }

    const chairPos = this.chair.mesh.position;
    if (
      !isFinite(chairPos.x) ||
      !isFinite(chairPos.y) ||
      !isFinite(chairPos.z)
    ) {
      this.state = "skiing";
      this.chair = null;
      this.grounded = true;
      this._chairLookYaw = 0;
      this._chairLookPitch = 0;
      return true;
    }

    // Smooth-follow the chair to eliminate per-physics-step jitter
    const rideSmooth = Math.min(1.0, 18.0 * dt);
    this.wx = this.wx + (chairPos.x - this.wx) * rideSmooth;
    this.wz = this.wz + (chairPos.z - this.wz) * rideSmooth;
    const rideOffset =
      this.targetLine && this.targetLine.type === "tram"
        ? 1.8
        : this.targetLine && this.targetLine.type === "gondola"
          ? 1.05
          : 0.68;
    const targetY = chairPos.y - rideOffset;
    this.y = this.y + (targetY - this.y) * rideSmooth;
    // Smoothly interpolate heading to avoid snapping when yaw changes
    const rawHeading = this.chair.mesh.rotation.y;
    let headingDiff = rawHeading - this.heading;
    while (headingDiff > Math.PI) headingDiff -= Math.PI * 2;
    while (headingDiff < -Math.PI) headingDiff += Math.PI * 2;
    this.heading += headingDiff * Math.min(1.0, 10.0 * dt);
    this.speed = this.targetLine.speed || 8.0;

    // Free-look while riding: left/right arrows rotate camera, W/S pitch
    const lookSpeed = 2.0; // radians/sec
    const pitchSpeed = 2.5;
    if (this._keys.left) this._chairLookYaw += lookSpeed * dt;
    if (this._keys.right) this._chairLookYaw -= lookSpeed * dt;
    if (this._keys.lookUp)
      this._chairLookPitch = Math.min(
        this._chairLookPitch + pitchSpeed * dt,
        8.0,
      );
    if (this._keys.lookDown)
      this._chairLookPitch = Math.max(
        this._chairLookPitch - pitchSpeed * dt,
        -2.0,
      );
    // Gently return pitch to neutral when not pressing
    if (!this._keys.lookUp && !this._keys.lookDown) {
      this._chairLookPitch *= Math.pow(0.99, dt * 60);
    }

    // Check for dismount at summit station (progress ~0.47 - 0.50)
    let reachedTop = false;
    if (this.chair.progress >= 0.465 && this.chair.progress <= 0.505) {
      reachedTop = true;
    }

    if (reachedTop) {
      const line = this.targetLine;
      this.state = "skiing";
      this.chair = null;
      this.targetLine = null;
      this.targetStation = null;
      this._chairLookYaw = 0;
      this._chairLookPitch = 0;
      this.vy = 0;
      this.grounded = true;

      // Smooth step-off onto summit snow ramp with forward glide
      const dismountAngle =
        line && line.yawUphill !== undefined ? line.yawUphill : this.heading;
      this.heading = dismountAngle;
      const pushSpeed = 5.0;
      this.vx = Math.sin(dismountAngle) * pushSpeed;
      this.vz = Math.cos(dismountAngle) * pushSpeed;
      this.speed = pushSpeed;
      this.y = this.terrain.getInterpolatedHeight(this.wx, this.wz);
    }
    return true;
  }

  _isNearChairlift(wx, wz, chairlifts, threshold = 30) {
    if (!chairlifts || !chairlifts.lines || chairlifts.lines.length === 0)
      return false;
    for (const line of chairlifts.lines) {
      const base =
        line.baseStation || (line.p1.y < line.p2.y ? line.p1 : line.p2);
      const dSq = (wx - base.x) ** 2 + (wz - base.z) ** 2;
      if (dSq <= threshold * threshold) return true;
    }
    return false;
  }

  /** Interpolate visual position between prev and current physics state for sub-frame accuracy */
  interpolateVisuals(alpha, dt) {
    if (!this.active || !this.mesh) return;

    // Snowmobile visuals are handled by Snowmobiles.interpolateVisuals() in main.js
    // (no longer done here)
    if (this.state === "snowmobile" && this.snowmobile) {
      // Rider is ON the snowmobile — seat the skier mesh on it
      const sno = this.snowmobile;
      const rp = sno.getRiderPosition();
      this.mesh.position.set(rp.x, rp.y + 0.15, rp.z);
      this.mesh.rotation.y = sno.mesh ? sno.mesh.rotation.y : sno.heading;
      this.mesh.rotation.x = -0.2; // lean forward like a rider
      this.mesh.rotation.z = sno.mesh ? sno.mesh.rotation.z * 0.5 : 0;

      // Seated snowmobile riding pose
      if (this._leftLeg && this._rightLeg) {
        this._leftLeg.rotation.x = -1.4;
        this._rightLeg.rotation.x = -1.4;
        this._leftLeg.position.set(-0.07, 0.1, 0.08);
        this._rightLeg.position.set(0.07, 0.1, 0.08);
      }
      if (this._leftSki && this._rightSki) {
        this._leftSki.rotation.x = 0;
        this._rightSki.rotation.x = 0;
        this._leftSki.rotation.y = 0;
        this._rightSki.rotation.y = 0;
        this._leftSki.rotation.z = 0;
        this._rightSki.rotation.z = 0;
        this._leftSki.position.set(-0.09, -0.08, 0.2);
        this._rightSki.position.set(0.09, -0.08, 0.2);
      }
      if (this._leftPole && this._rightPole) {
        // Arms forward gripping handlebars
        this._leftPole.rotation.x = 1.4;
        this._rightPole.rotation.x = 1.4;
        this._leftPole.rotation.z = -0.3;
        this._rightPole.rotation.z = 0.3;
        this._leftPole.position.set(-0.14, 0.3, 0.28);
        this._rightPole.position.set(0.14, 0.3, 0.28);
      }
      if (this._torso) {
        this._torso.rotation.x = -0.2;
        this._torso.position.set(0, 0.28, 0);
      }
      if (this._head) this._head.rotation.set(0, 0, 0);
      if (this._helmet) this._helmet.rotation.set(0, 0, 0);

      this._lastLeftPoint = null;
      this._lastRightPoint = null;
      if (this._parachute) this._parachute.visible = false;
      return;
    }

    if (this.state === "riding") {
      // Lock visuals directly to chair mesh for 100% jitter-free synchronization
      if (this.chair && this.chair.mesh) {
        const cp = this.chair.mesh.position;
        const rideOffset =
          this.targetLine && this.targetLine.type === "tram"
            ? 1.8
            : this.targetLine && this.targetLine.type === "gondola"
              ? 1.05
              : 0.68;
        this.mesh.position.set(cp.x, cp.y - rideOffset + 0.15, cp.z);
        this.mesh.rotation.y = this.chair.mesh.rotation.y;
        this.mesh.rotation.x = 0;
        this.mesh.rotation.z = 0;
      }

      // Natural seated pose while riding
      if (this._leftLeg && this._rightLeg) {
        this._leftLeg.rotation.x = -1.2;
        this._rightLeg.rotation.x = -1.2;
        this._leftLeg.position.set(-0.09, 0.14, 0.06);
        this._rightLeg.position.set(0.09, 0.14, 0.06);
      }
      if (this._leftSki && this._rightSki) {
        this._leftSki.rotation.x = 0.0;
        this._rightSki.rotation.x = 0.0;
        this._leftSki.rotation.y = 0;
        this._rightSki.rotation.y = 0;
        this._leftSki.rotation.z = 0;
        this._rightSki.rotation.z = 0;
        this._leftSki.position.set(-0.09, -0.16, 0.14);
        this._rightSki.position.set(0.09, -0.16, 0.14);
      }
      if (this._leftArm && this._rightArm) {
        this._leftArm.rotation.set(0.3, 0, -0.1);
        this._rightArm.rotation.set(0.3, 0, 0.1);
      } else if (this._leftPole && this._rightPole) {
        this._leftPole.rotation.x = 0.3;
        this._rightPole.rotation.x = 0.3;
        this._leftPole.rotation.z = -0.15;
        this._rightPole.rotation.z = 0.15;
        this._leftPole.position.set(-0.25, 0.22, 0.05);
        this._rightPole.position.set(0.25, 0.22, 0.05);
      }
      if (this._torso) {
        this._torso.rotation.set(0, 0, 0);
        this._torso.position.set(0, 0.32, 0);
      }
      if (this._head) this._head.rotation.set(0, 0, 0);
      if (this._helmet) this._helmet.rotation.set(0, 0, 0);

      // Hide trails and parachute while riding
      this._lastLeftPoint = null;
      this._lastRightPoint = null;
      if (this._parachute) this._parachute.visible = false;
      return;
    }

    // Position Lerp
    const safeAlpha = isFinite(alpha) ? alpha : 1;
    const safeDt = isFinite(dt) && dt > 0 ? dt : 0;
    const x = this._prevWx + (this.wx - this._prevWx) * safeAlpha;
    const z = this._prevWz + (this.wz - this._prevWz) * safeAlpha;
    const y = this._prevY + (this.y - this._prevY) * safeAlpha;

    if (!isFinite(x) || !isFinite(y) || !isFinite(z)) return;

    // Smoothly decay knee compression force over time
    if (this._kneeCompression > 0) {
      this._kneeCompression *= Math.pow(0.01, safeDt);
      if (this._kneeCompression < 0.001) this._kneeCompression = 0;
    }

    this.mesh.position.set(
      x,
      y + 0.035 - (this._kneeCompression || 0) * 0.42,
      z,
    );

    // Frame-rate independent exponential tracking
    const yawSmooth = 1 - Math.exp(-32 * safeDt);
    const smoothFactor = 1 - Math.exp(-16 * safeDt);

    // Mesh Rotation
    const targetRot = isFinite(this.heading) ? this.heading : 0;
    let diff = targetRot - this.mesh.rotation.y;
    if (isFinite(diff)) {
      while (diff < -Math.PI) diff += Math.PI * 2;
      while (diff > Math.PI) diff -= Math.PI * 2;
      this.mesh.rotation.y += diff * yawSmooth;
    } else {
      this.mesh.rotation.y = targetRot;
    }
    // Lean into the turn crisply
    const steerInput = isFinite(this._steerInput) ? this._steerInput : 0;
    const angVel = isFinite(this.angularVelocity) ? this.angularVelocity : 0;
    const targetLean = -steerInput * 0.32 - angVel * 0.05;
    if (!isFinite(this._currentLean)) this._currentLean = 0;
    this._currentLean += (targetLean - this._currentLean) * smoothFactor;
    // Lerp climb weight smoothly
    if (!isFinite(this._climbWeight)) this._climbWeight = 0.0;
    const targetClimbWeight = this.isClimbing ? 1.0 : 0.0;
    this._climbWeight += (targetClimbWeight - this._climbWeight) * smoothFactor;

    // Ski Edge Roll & Body Leaning
    const edgeRollTarget = -angVel * 0.22;
    if (!isFinite(this._currentEdgeRoll)) this._currentEdgeRoll = 0;
    this._currentEdgeRoll +=
      (edgeRollTarget - this._currentEdgeRoll) * smoothFactor;

    if (this._leftSki && this._rightSki) {
      this._leftSki.rotation.z = this._currentEdgeRoll;
      this._rightSki.rotation.z = this._currentEdgeRoll;
    }

    // GS Tuck Stance & Body Lean (or Hockey-Stop / Snowplow check when braking)
    const isTucking = this._keys.forward && this.grounded && !this.isClimbing;
    const isBraking = this._keys.brake && this.grounded && !this.isClimbing;
    const safeSpeed = isFinite(this.speed) ? this.speed : 0;
    const tuckWeightTarget = isTucking
      ? 1.0
      : isBraking
        ? 0.0
        : Math.min(safeSpeed / 12.0, 0.6);
    if (!isFinite(this._tuckWeight)) this._tuckWeight = 0;
    this._tuckWeight += (tuckWeightTarget - this._tuckWeight) * smoothFactor;

    const brakeWeightTarget = isBraking ? 1.0 : 0.0;
    if (!isFinite(this._brakeWeight)) this._brakeWeight = 0;
    this._brakeWeight += (brakeWeightTarget - this._brakeWeight) * smoothFactor;

    if (!this.isClimbing && this._torso) {
      const compressionOffset =
        (this._kneeCompression || 0) + this._brakeWeight * 0.05;
      this._torso.position.y =
        0.32 - this._tuckWeight * 0.08 - compressionOffset;
      this._torso.rotation.x =
        this._tuckWeight * 0.35 - this._brakeWeight * 0.14;
      const counterRot = angVel * 0.06;
      this._torso.rotation.y = counterRot;
      if (this._head) this._head.rotation.y = counterRot;
      if (this._helmet) this._helmet.rotation.y = counterRot;
    }

    // Visual rotation: Tilt skier based on steering + powder tip float + airtime tricks
    const lean = isFinite(this._currentLean) ? this._currentLean : 0;
    const safeVy = isFinite(this.vy) ? this.vy : 0;
    const pDepth = this._powderDepth || 0;
    const tipFloatPitch =
      this.grounded && !this.isClimbing && !this._onWater
        ? -pDepth * Math.min(1.0, safeSpeed / 14.0) * 0.09 +
          this._brakeWeight * pDepth * 0.07
        : 0;
    let targetPitch =
      (this.cameraPitch || 0) * 0.5 - safeVy * 0.02 + tipFloatPitch;
    if (this.isClimbing) {
      targetPitch += 0.4 * this._climbWeight; // Lean forward into the slope
    }
    if (!isFinite(targetPitch)) targetPitch = 0;

    if (!this.grounded) {
      this.mesh.rotation.y = targetRot + (this.airSpinYaw || 0);
      this.mesh.rotation.x = targetPitch + (this.airSpinPitch || 0);
      this.mesh.rotation.z = lean;

      // Grab Visual Posing
      if (this.airGrabName) {
        if (this._leftSki && this._rightSki) {
          this._leftSki.rotation.y = 0.35;
          this._rightSki.rotation.y = -0.35;
        }
        if (this._leftLeg && this._rightLeg) {
          this._leftLeg.rotation.x = -0.5;
          this._rightLeg.rotation.x = -0.5;
        }
        if (this._leftArm && this._rightArm) {
          this._leftArm.rotation.x = 0.9;
          this._rightArm.rotation.x = 0.9;
        }
        if (this._torso) {
          this._torso.rotation.x = 0.5;
        }
      } else {
        if (this._leftSki && this._rightSki) {
          this._leftSki.rotation.y = 0;
          this._rightSki.rotation.y = 0;
        }
        if (this._leftLeg && this._rightLeg) {
          this._leftLeg.rotation.x = 0;
          this._rightLeg.rotation.x = 0;
        }
        if (this._leftArm && this._rightArm) {
          this._leftArm.rotation.x = 0;
          this._rightArm.rotation.x = 0;
        }
      }
    } else {
      this.mesh.rotation.z = lean;
      this.mesh.rotation.x = targetPitch;
      if (this._leftSki && this._rightSki) {
        // Subtle snowplow wedge when braking without hard turn
        const plowAngle =
          this._brakeWeight * (1 - Math.min(1, Math.abs(steerInput))) * 0.16;
        this._leftSki.rotation.y = -plowAngle;
        this._rightSki.rotation.y = plowAngle;
      }
      if (this._leftLeg && this._rightLeg) {
        const kneeBend = 0.08 + this._tuckWeight * 0.14;
        this._leftLeg.rotation.x = kneeBend;
        this._rightLeg.rotation.x = kneeBend;
      }
      if (this._leftArm && this._rightArm) {
        const armPitch =
          -0.25 - this._tuckWeight * 0.35 + this._brakeWeight * 0.18;
        this._leftArm.rotation.x = armPitch;
        this._rightArm.rotation.x = armPitch;
        this._leftArm.rotation.z = -0.12 - this._brakeWeight * 0.14;
        this._rightArm.rotation.z = 0.12 + this._brakeWeight * 0.14;
      }
    }

    // Cross-country/skinning glide stride animation on individual mesh parts
    if (
      this._leftSki &&
      this._rightSki &&
      this._leftLeg &&
      this._rightLeg &&
      this._leftPole &&
      this._rightPole &&
      this._torso
    ) {
      const phase = this.climbPhase || 0;

      const leftVal = Math.sin(phase) * this._climbWeight;
      const rightVal = Math.sin(phase + Math.PI) * this._climbWeight;
      const leftLift = Math.max(0, Math.sin(phase)) * this._climbWeight;
      const rightLift =
        Math.max(0, Math.sin(phase + Math.PI)) * this._climbWeight;

      const splay = 0.0;

      // Update Skis splay, lift and stride
      this._leftSki.rotation.y = splay;
      this._rightSki.rotation.y = -splay;
      this._leftSki.position.z = leftVal * 0.35;
      this._rightSki.position.z = rightVal * 0.35;

      this._leftSki.position.y = 0.015 + leftLift * 0.02;
      this._rightSki.position.y = 0.015 + rightLift * 0.02;

      // Update Legs stride and lift
      this._leftLeg.position.z = leftVal * 0.35;
      this._rightLeg.position.z = rightVal * 0.35;
      this._leftLeg.position.y = 0.12 + leftLift * 0.02;
      this._rightLeg.position.y = 0.12 + rightLift * 0.02;

      // Update Arms & Poles plant in opposition to skis
      if (this._leftArm && this._rightArm) {
        if (this.isClimbing) {
          this._leftArm.rotation.x = -0.2 - rightVal * 0.5;
          this._rightArm.rotation.x = -0.2 - leftVal * 0.5;
        }
        this._leftArm.position.x = -0.105 + leftVal * 0.01;
        this._rightArm.position.x = 0.105 + leftVal * 0.01;
        this._leftArm.position.y =
          0.39 - this._tuckWeight * 0.06 - (this._kneeCompression || 0);
        this._rightArm.position.y =
          0.39 - this._tuckWeight * 0.06 - (this._kneeCompression || 0);
      } else {
        this._leftPole.position.z = rightVal * 0.3;
        this._leftPole.position.y = 0.22 + rightLift * 0.04;
        this._leftPole.rotation.x = -rightVal * 0.45;
        this._leftPole.rotation.z =
          -0.2 * (1 - this._climbWeight) - 0.25 * this._climbWeight;

        this._rightPole.position.z = leftVal * 0.3;
        this._rightPole.position.y = 0.22 + leftLift * 0.04;
        this._rightPole.rotation.x = -leftVal * 0.45;
        this._rightPole.rotation.z =
          0.2 * (1 - this._climbWeight) + 0.25 * this._climbWeight;
      }

      // Torso & Head Bobbing & Swaying to look alive
      this._torso.position.x = leftVal * 0.01;
      if (this._head) {
        this._head.position.x = leftVal * 0.01;
        this._head.position.y =
          0.5 - this._tuckWeight * 0.08 - (this._kneeCompression || 0);
      }
      if (this._helmet) {
        this._helmet.position.x = leftVal * 0.01;
        this._helmet.position.y =
          0.5 - this._tuckWeight * 0.08 - (this._kneeCompression || 0);
      }
      if (this._goggles) {
        this._goggles.position.x = leftVal * 0.01;
        this._goggles.position.y =
          0.505 - this._tuckWeight * 0.08 - (this._kneeCompression || 0);
      }
    }

    // Toggle Parachute visibility and animation
    if (this._parachute) {
      this._parachute.visible = this.paragliding && !this.firstPerson;
      if (this.paragliding) {
        this._parachute.position.set(
          x,
          y + 0.15 - (this._kneeCompression || 0) * 0.5,
          z,
        );
        const targetRotZ = -lean * 0.5;
        const targetRotX = -targetPitch * 0.5 - 0.2;
        this._parachute.rotation.y = this.heading;
        this._parachute.rotation.z +=
          (targetRotZ - this._parachute.rotation.z) * smoothFactor;
        this._parachute.rotation.x +=
          (targetRotX - this._parachute.rotation.x) * smoothFactor;
      }
    }

    // Keep head/torso hidden in first-person mode
    this._updateMeshVisibility();

    // Update splash particles
    this._updateSplashParticles(safeDt);
    this._updateSnowParticles(safeDt);

    // Dual Ski Carve Trails
    if (!this._trailsVisible) {
      if (this._leftTrail) this._leftTrail.visible = false;
      if (this._rightTrail) this._rightTrail.visible = false;
      return;
    }
    if (this._leftTrail) this._leftTrail.visible = true;
    if (this._rightTrail) this._rightTrail.visible = true;

    // Only draw new trail points when actively skiing on the ground and not on water
    if (!this.grounded || this._onWater || this.state !== "skiing") {
      this._lastLeftPoint = null;
      this._lastRightPoint = null;
      return;
    }

    const cosH = Math.cos(this.heading);
    const sinH = Math.sin(this.heading);
    const skiOffset = 0.09;

    // Calculate left and right ski track world coordinates
    const lx = x - cosH * skiOffset;
    const lz = z + sinH * skiOffset;
    const rx = x + cosH * skiOffset;
    const rz = z - sinH * skiOffset;

    // Sample terrain height directly under each ski so tracks sit nestled cleanly in the snow groove
    const groundL = this.terrain.getInterpolatedHeight(lx, lz);
    const groundR = this.terrain.getInterpolatedHeight(rx, rz);
    const trackLift = 0.09;
    const leftTrackY = (isFinite(groundL) ? groundL : y) + trackLift;
    const rightTrackY = (isFinite(groundR) ? groundR : y) + trackLift;

    // Only add a new segment if moved far enough (approx 0.25 units)
    let shouldAddSegment = false;
    if (this._lastLeftPoint && this._lastRightPoint) {
      const dx = lx - this._lastLeftPoint.x;
      const dz = lz - this._lastLeftPoint.z;
      if (dx * dx + dz * dz >= 0.09) {
        // >= 0.30 units spacing
        shouldAddSegment = true;
      }
    } else {
      // First touchdown point after jump, spawning, or chairlift dismount
      this._lastLeftPoint = { x: lx, y: leftTrackY, z: lz };
      this._lastRightPoint = { x: rx, y: rightTrackY, z: rz };
    }

    if (shouldAddSegment && this._leftTrail && this._rightTrail) {
      const maxTrailVerts = this._maxTrailVerts || 40000;
      const lPosAttr = this._leftTrail.geometry.attributes.position;
      const rPosAttr = this._rightTrail.geometry.attributes.position;
      const lArr = lPosAttr.array;
      const rArr = rPosAttr.array;
      let didShift = false;

      // Batch-shift in place when buffer is full so shifts stay rare
      if (this._trailVertCount + 2 > maxTrailVerts) {
        const dropVerts = 2000;
        const dropFloats = dropVerts * 3;
        const keepFloats = (this._trailVertCount - dropVerts) * 3;
        lArr.copyWithin(0, dropFloats, dropFloats + keepFloats);
        rArr.copyWithin(0, dropFloats, dropFloats + keepFloats);
        this._trailVertCount -= dropVerts;
        didShift = true;
      }

      const offset = this._trailVertCount * 3;
      lArr[offset + 0] = this._lastLeftPoint.x;
      lArr[offset + 1] = this._lastLeftPoint.y;
      lArr[offset + 2] = this._lastLeftPoint.z;
      lArr[offset + 3] = lx;
      lArr[offset + 4] = leftTrackY;
      lArr[offset + 5] = lz;

      rArr[offset + 0] = this._lastRightPoint.x;
      rArr[offset + 1] = this._lastRightPoint.y;
      rArr[offset + 2] = this._lastRightPoint.z;
      rArr[offset + 3] = rx;
      rArr[offset + 4] = rightTrackY;
      rArr[offset + 5] = rz;

      this._lastLeftPoint.x = lx;
      this._lastLeftPoint.y = leftTrackY;
      this._lastLeftPoint.z = lz;

      this._lastRightPoint.x = rx;
      this._lastRightPoint.y = rightTrackY;
      this._lastRightPoint.z = rz;

      this._trailVertCount += 2;

      if (didShift) {
        lPosAttr.clearUpdateRanges();
        rPosAttr.clearUpdateRanges();
      } else {
        lPosAttr.addUpdateRange(offset, 6);
        rPosAttr.addUpdateRange(offset, 6);
      }
      lPosAttr.needsUpdate = true;
      rPosAttr.needsUpdate = true;
      this._leftTrail.geometry.setDrawRange(0, this._trailVertCount);
      this._rightTrail.geometry.setDrawRange(0, this._trailVertCount);
    }
  }

  /** Get the chase or first-person camera target position and look-at (uses pre-allocated vectors) */
  getCameraTarget(alpha, dt) {
    // Snowmobile camera
    if (this.state === "snowmobile" && this.snowmobile) {
      const sno = this.snowmobile;

      if (this.firstPerson) {
        const rp = sno.getRiderPosition();
        const snoHeading = sno.mesh ? sno.mesh.rotation.y : sno.heading;
        const snoPitch = sno.mesh ? sno.mesh.rotation.x : 0;
        const snoRoll = sno.mesh ? sno.mesh.rotation.z : 0;

        const eyeH = 0.44;
        const fwdOffset = 0.06;
        const sinH = Math.sin(snoHeading);
        const cosH = Math.cos(snoHeading);

        const cx = rp.x + sinH * fwdOffset;
        const cy = rp.y + eyeH;
        const cz = rp.z + cosH * fwdOffset;

        const pitch = snoPitch + (this.cameraPitch || 0) - 0.08;
        const cosP = Math.cos(pitch);
        const sinP = Math.sin(pitch);

        const fx = sinH * cosP;
        const fy = sinP;
        const fz = cosH * cosP;

        this._camPosVec.set(cx, cy, cz);
        this._lookAtVec.set(cx + fx * 15, cy + fy * 15, cz + fz * 15);

        this._camUpVec.set(
          -Math.sin(snoRoll) * cosH,
          Math.cos(snoRoll),
          Math.sin(snoRoll) * sinH,
        );

        const speedFov = Math.min(sno.speed * 0.4, 10);
        return {
          position: this._camPosVec,
          lookAt: this._lookAtVec,
          up: this._camUpVec,
          fov: 72 + speedFov,
        };
      }

      const camDist = 8.0 + Math.min(sno.speed * 0.3, 6.0); // Pull back at high speed
      const camHeight = 5.5 + Math.min(sno.speed * 0.1, 3.0);

      // Smooth heading lag for the snowmobile camera
      if (this._snowCamHeading === undefined)
        this._snowCamHeading = sno.heading;
      let hdiff = sno.heading - this._snowCamHeading;
      while (hdiff < -Math.PI) hdiff += Math.PI * 2;
      while (hdiff > Math.PI) hdiff -= Math.PI * 2;
      this._snowCamHeading += hdiff * Math.min(1, 5.0 * (dt || 0.016));

      const cx = sno.wx - Math.sin(this._snowCamHeading) * camDist;
      const cz = sno.wz - Math.cos(this._snowCamHeading) * camDist;
      let cy = sno.y + camHeight;

      // Keep camera above terrain
      const terrH = this.terrain.getInterpolatedHeight(cx, cz);
      if (isFinite(terrH) && cy < terrH + 2.5) cy = terrH + 2.5;

      if (this._snowCamY === undefined) this._snowCamY = cy;
      this._snowCamY +=
        (cy - this._snowCamY) * Math.min(1, 4.0 * (dt || 0.016));

      this._camPosVec.set(cx, this._snowCamY, cz);
      this._lookAtVec.set(sno.wx, sno.y + 1.0, sno.wz);
      this._camUpVec.set(0, 1, 0);
      return {
        position: this._camPosVec,
        lookAt: this._lookAtVec,
        up: this._camUpVec,
        fov: 55,
      };
    }

    // Dedicated rock-solid ride camera when on a chairlift or tram
    if (this.state === "riding" && this.chair && this.chair.mesh) {
      const cp = this.chair.mesh.position;
      const rideOffset =
        this.targetLine && this.targetLine.type === "tram"
          ? 1.8
          : this.targetLine && this.targetLine.type === "gondola"
            ? 1.05
            : 0.68;
      const curX = cp.x;
      const curZ = cp.z;
      const curY = cp.y - rideOffset;

      const chairHeading = this.chair.mesh.rotation.y;
      const camHeading = chairHeading + this._chairLookYaw;

      if (this.firstPerson) {
        const pitch = this._chairLookPitch - 0.05;
        const cosP = Math.cos(pitch);
        const sinP = Math.sin(pitch);
        const sinH = Math.sin(camHeading);
        const cosH = Math.cos(camHeading);

        const cx = curX + sinH * 0.15;
        const cy = curY + 0.62;
        const cz = curZ + cosH * 0.15;

        this._camPosVec.set(cx, cy, cz);
        this._lookAtVec.set(
          cx + sinH * cosP * 15,
          cy + sinP * 15,
          cz + cosH * cosP * 15,
        );
        this._camUpVec.set(0, 1, 0);
        return {
          position: this._camPosVec,
          lookAt: this._lookAtVec,
          up: this._camUpVec,
          fov: 68,
        };
      }

      const camDist = 7.5;
      const camHeight = 3.2 + this._chairLookPitch * 1.5;

      const camX = curX - Math.sin(camHeading) * camDist;
      const camZ = curZ - Math.cos(camHeading) * camDist;
      const camY = curY + camHeight;

      const lookY = curY + 0.8 + this._chairLookPitch * 0.5;

      this._camPosVec.set(camX, camY, camZ);
      this._lookAtVec.set(curX, lookY, curZ);
      this._camUpVec.set(0, 1, 0);
      return {
        position: this._camPosVec,
        lookAt: this._lookAtVec,
        up: this._camUpVec,
        fov: 55,
      };
    }

    // First-person ski camera mode
    if (this.firstPerson && this.mesh) {
      this.mesh.updateMatrixWorld();

      // Eye position in local mesh coordinates (Y=0.38 is eye level, Z=0.03 is slightly forward)
      this._fpLocalEye.set(0, 0.38, 0.03);
      this._fpEyeWorld
        .copy(this._fpLocalEye)
        .applyMatrix4(this.mesh.matrixWorld);

      // Subtle speed vibration / chatter when skiing fast (deep powder feels silky-smooth vs. hardpack)
      if (this.grounded && this.speed > 6.0) {
        const smoothPowder = 1.0 - (this._powderDepth || 0) * 0.72;
        const chatter =
          Math.min((this.speed - 6.0) / 14.0, 1.0) * 0.012 * smoothPowder;
        this._fpEyeWorld.y += (Math.random() - 0.5) * chatter;
        this._fpEyeWorld.x += (Math.random() - 0.5) * chatter * 0.5;
      }

      // Terrain clearance guard
      const terrH = this.terrain.getInterpolatedHeight(
        this._fpEyeWorld.x,
        this._fpEyeWorld.z,
      );
      if (isFinite(terrH) && this._fpEyeWorld.y < terrH + 0.35) {
        this._fpEyeWorld.y = terrH + 0.35;
      }

      // Look direction:
      // Base glance is pitched down slightly (-0.12 rad, ~7 deg) so slopes and ski tips are naturally in view
      const totalPitch = (this.cameraPitch || 0) - 0.12;

      this._fpLocalFwd.set(0, Math.sin(totalPitch), Math.cos(totalPitch));
      this._fpLocalUp.set(0, Math.cos(totalPitch), -Math.sin(totalPitch));

      this._fpWorldFwd
        .copy(this._fpLocalFwd)
        .applyQuaternion(this.mesh.quaternion);
      this._camUpVec
        .copy(this._fpLocalUp)
        .applyQuaternion(this.mesh.quaternion);

      // On the ground, dampen roll slightly to prevent disorientation during fast carving turns
      if (this.grounded) {
        this._camUpVec.lerp(new THREE.Vector3(0, 1, 0), 0.35).normalize();
      }

      this._camPosVec.copy(this._fpEyeWorld);
      this._lookAtVec
        .copy(this._fpEyeWorld)
        .addScaledVector(this._fpWorldFwd, 15.0);

      // Dynamic FOV with speed & tuck
      const isTucking = this._keys.forward && this.grounded && !this.isClimbing;
      const tuckFov = isTucking ? 4 : 0;
      const speedFov = Math.min(this.speed * 0.35, 8);
      const fov = 72 + tuckFov + speedFov;

      return {
        position: this._camPosVec,
        lookAt: this._lookAtVec,
        up: this._camUpVec,
        fov,
      };
    }

    // Interpolate everything strictly to exactly match visual drawing
    let x = this._prevWx + (this.wx - this._prevWx) * alpha;
    let z = this._prevWz + (this.wz - this._prevWz) * alpha;
    let h = this._prevY + (this.y - this._prevY) * alpha;

    // NaN guard: if interpolation produced garbage, fall back to last known good values
    if (!isFinite(x)) x = this.wx || 0;
    if (!isFinite(z)) z = this.wz || 0;
    if (!isFinite(h)) h = this.y || 0;

    // Use dt for frame-rate independent smoothing (fall back to 1/60 if missing)
    const frameDt = dt || 1 / 60;

    // Camera tracks smoothed POSITION movement, not velocity or heading.
    if (this.cameraHeading === undefined) this.cameraHeading = this.heading;
    if (this._smoothTravelX === undefined) {
      this._smoothTravelX = 0;
      this._smoothTravelZ = 0;
    }

    // Accumulate actual position movement into a heavily smoothed travel direction
    const dx = x - (this._lastCamTrackX || x);
    const dz = z - (this._lastCamTrackZ || z);
    this._lastCamTrackX = x;
    this._lastCamTrackZ = z;

    const moveSmooth = 1 - Math.exp(-14 * frameDt);
    this._smoothTravelX += (dx - this._smoothTravelX) * moveSmooth;
    this._smoothTravelZ += (dz - this._smoothTravelZ) * moveSmooth;

    if (!isFinite(this._smoothTravelX)) this._smoothTravelX = 0;
    if (!isFinite(this._smoothTravelZ)) this._smoothTravelZ = 0;

    const travelMag = Math.sqrt(
      this._smoothTravelX * this._smoothTravelX +
        this._smoothTravelZ * this._smoothTravelZ,
    );
    const targetHeading =
      travelMag > 0.002 && this.speed > 1.2
        ? Math.atan2(this._smoothTravelX, this._smoothTravelZ)
        : this.heading;
    let diff = targetHeading - this.cameraHeading;
    if (isFinite(diff)) {
      while (diff < -Math.PI) diff += Math.PI * 2;
      while (diff > Math.PI) diff -= Math.PI * 2;
      const camFollowRate =
        (this._steerInput || 0) !== 0 || this._keys.brake ? 14.0 : 10.0;
      const headingSmooth = 1 - Math.exp(-camFollowRate * frameDt);
      this.cameraHeading += diff * headingSmooth;
    }

    const preset = this.cameraPreset;
    const targetCamDist = preset.dist;
    const pitchForCam = this.cameraPitch || 0;
    const targetCamHeight = preset.height + pitchForCam * preset.pitchMul;

    let collisionDist = targetCamDist;
    let collisionHeightBonus = 0;

    for (let i = 0; i < 3; i++) {
      const testX = x - Math.sin(this.cameraHeading) * collisionDist;
      const testZ = z - Math.cos(this.cameraHeading) * collisionDist;
      const terrainHAtCam = this.terrain.getInterpolatedHeight(testX, testZ);

      if (isFinite(terrainHAtCam) && terrainHAtCam > h + 1.0) {
        collisionDist *= 0.75;
        collisionHeightBonus += 1.5;
      } else {
        break;
      }
    }

    if (this._currentCamDist === undefined)
      this._currentCamDist = targetCamDist;
    if (this._currentCamHeightBonus === undefined)
      this._currentCamHeightBonus = 0;

    const isPullingIn = collisionDist < this._currentCamDist;
    const distSmooth = 1 - Math.pow(isPullingIn ? 0.00001 : 0.001, frameDt);
    this._currentCamDist += (collisionDist - this._currentCamDist) * distSmooth;
    this._currentCamHeightBonus +=
      (collisionHeightBonus - this._currentCamHeightBonus) * distSmooth;

    const camX = x - Math.sin(this.cameraHeading) * this._currentCamDist;
    const camZ = z - Math.cos(this.cameraHeading) * this._currentCamDist;
    let camY = h + targetCamHeight + this._currentCamHeightBonus;

    const terrainHAtCamFinal = this.terrain.getInterpolatedHeight(camX, camZ);
    const waveOffsetCam = this.water ? this.water.getWaveHeight(camX, camZ) : 0;
    const waveHCam =
      (this.seaLevel !== undefined ? this.seaLevel : 0) + waveOffsetCam;
    const isCamOverWater =
      isFinite(terrainHAtCamFinal) && terrainHAtCamFinal <= this.seaLevel;
    const surfaceHAtCam = isCamOverWater
      ? waveHCam
      : isFinite(terrainHAtCamFinal)
        ? terrainHAtCamFinal
        : -Infinity;
    const minHeightAboveGround = 2.5;
    if (
      isFinite(surfaceHAtCam) &&
      camY < surfaceHAtCam + minHeightAboveGround
    ) {
      camY = surfaceHAtCam + minHeightAboveGround;
    }

    if (!isFinite(camY)) camY = h + targetCamHeight;

    if (this._smoothCamY === undefined || !isFinite(this._smoothCamY))
      this._smoothCamY = camY;
    const ySmooth = 1 - Math.pow(0.01, frameDt);
    this._smoothCamY += (camY - this._smoothCamY) * ySmooth;
    if (!isFinite(this._smoothCamY)) this._smoothCamY = camY;

    const lookY = h + preset.lookY + pitchForCam * preset.lookPitchMul;
    if (this._smoothLookY === undefined || !isFinite(this._smoothLookY))
      this._smoothLookY = lookY;
    const lookYSmooth = 1 - Math.pow(0.005, frameDt);
    this._smoothLookY += (lookY - this._smoothLookY) * lookYSmooth;
    if (!isFinite(this._smoothLookY)) this._smoothLookY = lookY;

    this._camPosVec.set(camX, this._smoothCamY, camZ);
    this._lookAtVec.set(x, this._smoothLookY, z);
    this._camUpVec.set(0, 1, 0);
    return {
      position: this._camPosVec,
      lookAt: this._lookAtVec,
      up: this._camUpVec,
      fov: preset.fov,
    };
  }

  /** Toggle parachute flight state or launch from ground */
  toggleParachute() {
    if (this.state === "riding" || this.state === "waiting") return;

    if (this.grounded) {
      // Direct parachute launch from the snow/ground
      this.grounded = false;
      this.vy = Math.max(this.vy, 5.0);
      this.paragliding = true;
    } else {
      // Toggle parachute state in mid-air
      this.paragliding = !this.paragliding;
    }
  }

  // ---- Input handlers ----
  _onKeyDown(e) {
    if (e.target.tagName && e.target.tagName.toLowerCase() === "input") return;
    switch (e.key) {
      case "ArrowLeft":
        e.preventDefault();
        this._keys.left = true;
        break;
      case "a":
      case "A":
        e.preventDefault();
        if (this.state === "riding") {
          this._keys.avalanche = true;
        } else {
          this._keys.left = true;
        }
        break;
      case "ArrowRight":
      case "d":
      case "D":
        e.preventDefault();
        this._keys.right = true;
        break;
      case "ArrowUp":
      case "w":
      case "W":
        e.preventDefault();
        this._keys.forward = true;
        this._keys.lookUp = true;
        break;
      case "ArrowDown":
      case "s":
      case "S":
        e.preventDefault();
        this._keys.brake = true;
        this._keys.lookDown = true;
        break;
      case "Shift":
      case "z":
      case "Z":
        e.preventDefault();
        this._keys.grab = true;
        break;
      case "v":
      case "V":
        e.preventDefault();
        this.toggleCameraView();
        break;
      case "c":
      case "C":
        e.preventDefault();
        if (!this.firstPerson) {
          this.cycleCameraPreset();
        }
        break;
      case "x":
      case "X":
        this._keys.paraglide = true;
        this.toggleParachute();
        break;
      case " ":
        e.preventDefault();
        this._keys.jump = true;
        break;
      case "e":
      case "E":
        e.preventDefault();
        this._keys.mount = true;
        break;
    }
  }

  _onKeyUp(e) {
    switch (e.key) {
      case "ArrowLeft":
        this._keys.left = false;
        break;
      case "a":
      case "A":
        this._keys.left = false;
        this._keys.avalanche = false;
        break;
      case "ArrowRight":
      case "d":
      case "D":
        this._keys.right = false;
        break;
      case "ArrowUp":
      case "w":
      case "W":
        this._keys.forward = false;
        this._keys.lookUp = false;
        break;
      case "ArrowDown":
      case "s":
      case "S":
        this._keys.brake = false;
        this._keys.lookDown = false;
        break;
      case "Shift":
      case "z":
      case "Z":
        this._keys.grab = false;
        break;
      case "x":
      case "X":
        this._keys.paraglide = false;
        break;
      case " ":
        this._keys.jump = false;
        break;
      case "e":
      case "E":
        this._keys.mount = false;
        break;
    }
  }

  // ---- Water Splash Particle System ----

  /** Get or create a splash particle from the pool */
  _getSplashParticle() {
    for (const p of this._splashPool) {
      if (!p.active) {
        p.active = true;
        return p;
      }
    }
    if (this._splashPool.length < this._splashPoolSize) {
      const p = {
        active: true,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 1,
        life: 0,
        maxLife: 0,
      };
      this._splashPool.push(p);
      return p;
    }
    // Pool full, overwrite round-robin
    const oldest = this._splashPool[this._splashCursor];
    this._splashCursor = (this._splashCursor + 1) % this._splashPoolSize;
    oldest.active = true;
    return oldest;
  }

  /** Emit a single splash particle at the given world position */
  _emitSplash(wx, waterY, wz) {
    const p = this._getSplashParticle();

    // Offset sideways from skier center (to the left/right ski)
    const sideOffset = (Math.random() - 0.5) * 0.3;
    const fwdOffset = (Math.random() - 0.5) * 0.4;
    const sinH = Math.sin(this.heading);
    const cosH = Math.cos(this.heading);

    p.x = wx + cosH * sideOffset + sinH * fwdOffset;
    p.y = waterY + 0.05 + Math.random() * 0.1;
    p.z = wz - sinH * sideOffset + cosH * fwdOffset;

    // Spray outward and upward — velocity based on skier speed
    const speedFactor = Math.min(this.speed * 0.15, 2.5);
    const spreadAngle = (Math.random() - 0.5) * Math.PI * 0.8;
    const launchAngle = this.heading + Math.PI + spreadAngle; // Spray backward

    p.vx = Math.sin(launchAngle) * speedFactor * (0.5 + Math.random() * 0.5);
    p.vy = 1.5 + Math.random() * 2.5 * speedFactor; // Upward spray
    p.vz = Math.cos(launchAngle) * speedFactor * (0.5 + Math.random() * 0.5);

    p.life = 0;
    p.maxLife = 0.4 + Math.random() * 0.4; // 0.4–0.8 seconds
    p.scale = 0.4 + Math.random() * 1.0;
  }

  /** Animate all active splash particles */
  _updateSplashParticles(dt) {
    const gravity = 12.0;
    const dummy = this._particleDummy;
    let imCount = 0;
    for (const p of this._splashPool) {
      if (!p.active) continue;

      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }

      // Physics
      p.vy -= gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      // Don't go below water level
      if (p.y < this.seaLevel) {
        p.y = this.seaLevel;
        p.vy = 0;
        p.vx *= 0.8;
        p.vz *= 0.8;
      }

      const t = p.life / p.maxLife;
      const s = p.scale * (1.0 - t * t);
      if (s > 0.01) {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        this._splashIM.setMatrixAt(imCount++, dummy.matrix);
      }
    }
    this._splashIM.count = imCount;
    if (imCount > 0) {
      this._splashIM.instanceMatrix.needsUpdate = true;
    }
  }

  // ---- Snow Powder Particle System ----

  /** Get or create a snow particle from the pool */
  _getSnowParticle() {
    for (const p of this._snowPool) {
      if (!p.active) {
        p.active = true;
        return p;
      }
    }
    if (this._snowPool.length < this._snowPoolSize) {
      const p = {
        active: true,
        x: 0,
        y: 0,
        z: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0,
        baseScale: 1,
      };
      this._snowPool.push(p);
      return p;
    }
    // Pool full, overwrite round-robin
    const oldest = this._snowPool[this._snowCursor];
    this._snowCursor = (this._snowCursor + 1) % this._snowPoolSize;
    oldest.active = true;
    return oldest;
  }

  /** Emit a lush billowy powder spray plume behind the ski tails & outer carve edge */
  _emitSnow(wx, snowY, wz, powderDepth = this._powderDepth || 0.7) {
    const p = this._getSnowParticle();

    const sinH = Math.sin(this.heading);
    const cosH = Math.cos(this.heading);
    const carveEdge = Math.sign(this.angularVelocity || 0);

    // Emit from just around ski waist/tails + bow splash at planing speeds in deep powder
    const isBowSplash =
      powderDepth > 0.45 && this.speed > 5.0 && Math.random() < 0.35;
    const sideOffset =
      (Math.random() - 0.5) * 0.36 - carveEdge * (0.14 * Math.random());
    const fwdPos = isBowSplash
      ? 0.15 + Math.random() * 0.25
      : -(0.22 + Math.random() * 0.32);

    p.x = wx + sinH * fwdPos + cosH * sideOffset;
    p.y = snowY + 0.02 + Math.random() * 0.08;
    p.z = wz + cosH * fwdPos - sinH * sideOffset;

    const depthScale = 0.55 + powderDepth * 0.85;
    const turnForce = Math.abs(this.angularVelocity || 0) * 0.45;
    p.vy = (0.16 + Math.random() * 0.36 + turnForce) * depthScale;

    // Fan backward & laterally off the downhill carving edge
    const speedFactor = Math.min(this.speed * 0.16, 2.8);
    const spreadAngle =
      (Math.random() - 0.5) * Math.PI * 0.8 - carveEdge * 0.45;
    const launchAngle = this.heading + Math.PI + spreadAngle;

    p.vx =
      Math.sin(launchAngle) *
      speedFactor *
      (0.35 + Math.random() * 0.55) *
      depthScale;
    p.vz =
      Math.cos(launchAngle) *
      speedFactor *
      (0.35 + Math.random() * 0.55) *
      depthScale;

    p.life = 0;
    p.maxLife = (0.36 + Math.random() * 0.34) * (0.85 + powderDepth * 0.35);
    p.baseScale = (0.18 + Math.random() * 0.28) * (0.75 + powderDepth * 0.55);
    p.rx = Math.random() * Math.PI;
    p.ry = Math.random() * Math.PI;
    p.rz = Math.random() * Math.PI;
  }

  /** Animate all active snow particles */
  _updateSnowParticles(dt) {
    const gravity = 1.2; // Very gentle downward settle
    const dummy = this._particleDummy;
    let imCount = 0;
    for (const p of this._snowPool) {
      if (!p.active) continue;

      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }

      // Horizontal drag
      p.vx *= 0.93;
      p.vz *= 0.93;

      // Physics: soft upward floating that gently settles
      p.vy -= gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const terrainH = this.terrain.getInterpolatedHeight(p.x, p.z);
      if (p.y < terrainH) {
        p.y = terrainH;
        p.vy = 0;
        p.vx *= 0.4;
        p.vz *= 0.4;
      }

      const t = p.life / p.maxLife;
      const s = p.baseScale * (1.0 + t * 1.2) * (1.0 - t * t);
      if (s > 0.01) {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.rx, p.ry, p.rz);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        this._snowIM.setMatrixAt(imCount++, dummy.matrix);
      }
    }
    this._snowIM.count = imCount;
    if (imCount > 0) {
      this._snowIM.instanceMatrix.needsUpdate = true;
    }
  }

  // ---- Skier mesh builder (detailed alpine skier) ----
  _buildSkier() {
    const group = new THREE.Group();
    const darkGearMat = new THREE.MeshStandardMaterial({
      color: 0x181a24,
      roughness: 0.45,
      metalness: 0.15,
    });
    const goggleMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.12,
      metalness: 0.85,
    });
    const packMat = new THREE.MeshStandardMaterial({
      color: 0x262936,
      roughness: 0.8,
    });

    // Tapered alpine jacket torso group with shoulders, collar & backpack
    const torsoGroup = new THREE.Group();
    torsoGroup.position.y = 0.32;
    const jacketGeo = new THREE.CylinderGeometry(0.092, 0.074, 0.22, 10);
    jacketGeo.scale(1.0, 1.0, 0.72);
    const jacket = new THREE.Mesh(jacketGeo, this._bodyMat);
    jacket.castShadow = true;
    torsoGroup.add(jacket);

    // Collar / neck gaiter
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.062, 0.045, 8),
      darkGearMat,
    );
    collar.position.y = 0.125;
    collar.castShadow = true;
    torsoGroup.add(collar);

    // Compact alpine ski backpack
    const pack = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.15, 0.055),
      packMat,
    );
    pack.position.set(0, 0.015, -0.072);
    pack.rotation.x = 0.08;
    pack.castShadow = true;
    torsoGroup.add(pack);

    group.add(torsoGroup);
    this._torso = torsoGroup;

    // Head
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.056, 10, 10),
      this._skinMat,
    );
    head.position.y = 0.5;
    head.castShadow = true;
    group.add(head);
    this._head = head;

    // Helmet shell
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.064, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
      this._bodyMat,
    );
    helmet.position.y = 0.5;
    helmet.rotation.x = -0.1;
    helmet.castShadow = true;
    group.add(helmet);
    this._helmet = helmet;

    // Ski goggles band & reflective lens
    const gogglesGroup = new THREE.Group();
    gogglesGroup.position.y = 0.505;
    const strap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.061, 0.061, 0.022, 12, 1, true),
      darkGearMat,
    );
    gogglesGroup.add(strap);
    const lens = new THREE.Mesh(
      new THREE.BoxGeometry(0.088, 0.032, 0.026),
      goggleMat,
    );
    lens.position.set(0, 0, 0.055);
    gogglesGroup.add(lens);
    group.add(gogglesGroup);
    this._goggles = gogglesGroup;

    // Legs with boots locked to bindings
    const createLeg = (side) => {
      const legGroup = new THREE.Group();
      legGroup.position.set(side * 0.062, 0.12, 0);

      // Thigh / knee / shin snow pant
      const thigh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.03, 0.13, 8),
        this._pantsMat,
      );
      thigh.position.set(0, 0.06, 0.01);
      thigh.rotation.x = -0.22;
      thigh.castShadow = true;
      legGroup.add(thigh);

      const shin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.026, 0.12, 8),
        this._pantsMat,
      );
      shin.position.set(0, -0.025, 0.015);
      shin.rotation.x = 0.24;
      shin.castShadow = true;
      legGroup.add(shin);

      // Ski boot locked onto ski binding
      const boot = new THREE.Mesh(
        new THREE.BoxGeometry(0.048, 0.052, 0.115),
        darkGearMat,
      );
      boot.position.set(side * 0.024, -0.082, 0.01);
      boot.castShadow = true;
      legGroup.add(boot);

      return legGroup;
    };

    const leftLeg = createLeg(-1);
    group.add(leftLeg);
    this._leftLeg = leftLeg;

    const rightLeg = createLeg(1);
    group.add(rightLeg);
    this._rightLeg = rightLeg;

    // Realistic carving skis with sidecut, camber, rocker, base edge, topsheet stripe & two-piece alpine bindings
    const skiMat = this._skiMat;
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x171a21,
      roughness: 0.28,
      metalness: 0.55,
    });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xff69b4,
      roughness: 0.35,
      metalness: 0.15,
    });
    const bindingMat = new THREE.MeshStandardMaterial({
      color: 0x1a1a24,
      roughness: 0.45,
      metalness: 0.25,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.25,
      metalness: 0.85,
    });

    const sharedSkiGeo = buildRealisticSkiGeometry({
      length: 1.02,
      waistWidth: 0.068,
      tipWidth: 0.098,
      tailWidth: 0.088,
      thickness: 0.019,
      tipRise: 0.082,
      tailRise: 0.042,
      camber: 0.009,
      centerZ: 0.04,
      segments: 16,
    });
    const sharedBaseGeo = buildRealisticSkiGeometry({
      length: 1.015,
      waistWidth: 0.072,
      tipWidth: 0.102,
      tailWidth: 0.091,
      thickness: 0.007,
      tipRise: 0.082,
      tailRise: 0.042,
      camber: 0.009,
      centerZ: 0.04,
      segments: 16,
    });
    const sharedStripeGeo = buildRealisticSkiGeometry({
      length: 0.86,
      waistWidth: 0.022,
      tipWidth: 0.032,
      tailWidth: 0.028,
      thickness: 0.004,
      tipRise: 0.065,
      tailRise: 0.032,
      camber: 0.009,
      centerZ: 0.05,
      segments: 14,
    });

    const createSki = (xOffset) => {
      const skiGroup = new THREE.Group();

      // Main sculpted topsheet body
      const plank = new THREE.Mesh(sharedSkiGeo, skiMat);
      plank.castShadow = true;
      skiGroup.add(plank);

      // Dark sintered base + subtle metal edge lip underneath
      const base = new THREE.Mesh(sharedBaseGeo, baseMat);
      base.position.y = -0.008;
      skiGroup.add(base);

      // Racing accent topsheet stripe matching player jacket
      const stripe = new THREE.Mesh(sharedStripeGeo, stripeMat);
      stripe.position.y = 0.01;
      skiGroup.add(stripe);

      // Riser plate
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(0.056, 0.01, 0.22),
        bindingMat,
      );
      plate.position.set(0, 0.02, 0.0);
      skiGroup.add(plate);

      // Two-piece alpine binding: toe piece + heel piece + brake arms
      const toePiece = new THREE.Mesh(
        new THREE.BoxGeometry(0.058, 0.024, 0.056),
        bindingMat,
      );
      toePiece.position.set(0, 0.034, 0.082);
      toePiece.castShadow = true;
      skiGroup.add(toePiece);

      const toeCap = new THREE.Mesh(
        new THREE.BoxGeometry(0.038, 0.012, 0.026),
        metalMat,
      );
      toeCap.position.set(0, 0.044, 0.088);
      skiGroup.add(toeCap);

      const heelPiece = new THREE.Mesh(
        new THREE.BoxGeometry(0.054, 0.032, 0.068),
        bindingMat,
      );
      heelPiece.position.set(0, 0.038, -0.072);
      heelPiece.castShadow = true;
      skiGroup.add(heelPiece);

      const heelLever = new THREE.Mesh(
        new THREE.BoxGeometry(0.034, 0.012, 0.042),
        metalMat,
      );
      heelLever.position.set(0, 0.048, -0.095);
      heelLever.rotation.x = -0.35;
      skiGroup.add(heelLever);

      // Brake arms tucked neatly above edges
      for (const bSide of [-1, 1]) {
        const brake = new THREE.Mesh(
          new THREE.BoxGeometry(0.006, 0.01, 0.055),
          metalMat,
        );
        brake.position.set(bSide * 0.04, 0.034, -0.042);
        brake.rotation.x = 0.25;
        skiGroup.add(brake);
      }

      skiGroup.position.set(xOffset, 0.012, 0);
      return skiGroup;
    };

    const leftSki = createSki(-0.09);
    group.add(leftSki);
    this._leftSki = leftSki;

    const rightSki = createSki(0.09);
    group.add(rightSki);
    this._rightSki = rightSki;

    // Articulated arms with gloved hands holding poles + baskets
    const createArmWithPole = (side) => {
      const armGroup = new THREE.Group();
      armGroup.position.set(side * 0.105, 0.39, 0.0);

      // Upper arm
      const upperArm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.026, 0.022, 0.13, 6),
        this._bodyMat,
      );
      upperArm.position.set(side * 0.022, -0.055, 0.01);
      upperArm.rotation.z = side * 0.28;
      upperArm.rotation.x = -0.15;
      upperArm.castShadow = true;
      armGroup.add(upperArm);

      // Forearm extending forward
      const foreArm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.018, 0.115, 6),
        this._bodyMat,
      );
      foreArm.position.set(side * 0.045, -0.11, 0.055);
      foreArm.rotation.x = -0.85;
      foreArm.castShadow = true;
      armGroup.add(foreArm);

      // Glove
      const glove = new THREE.Mesh(
        new THREE.SphereGeometry(0.024, 6, 6),
        darkGearMat,
      );
      glove.position.set(side * 0.048, -0.145, 0.105);
      glove.castShadow = true;
      armGroup.add(glove);

      // Pole attached directly to the glove (never floats!)
      const poleGroup = new THREE.Group();
      poleGroup.position.set(side * 0.048, -0.145, 0.105);
      poleGroup.rotation.x = 0.65;
      poleGroup.rotation.z = side * 0.14;

      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.009, 0.008, 0.44, 5),
        this._skiMat,
      );
      shaft.position.y = -0.19;
      poleGroup.add(shaft);

      const grip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.014, 0.055, 6),
        darkGearMat,
      );
      poleGroup.add(grip);

      const basket = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.032, 0.008, 8),
        darkGearMat,
      );
      basket.position.y = -0.37;
      poleGroup.add(basket);

      armGroup.add(poleGroup);
      return { armGroup, poleGroup };
    };

    const left = createArmWithPole(-1);
    group.add(left.armGroup);
    this._leftArm = left.armGroup;
    this._leftPole = left.poleGroup;

    const right = createArmWithPole(1);
    group.add(right.armGroup);
    this._rightArm = right.armGroup;
    this._rightPole = right.poleGroup;

    group.scale.setScalar(0.8); // Slightly larger than AI skiers
    return group;
  }

  // ---- Standalone Parachute builder (attached directly to skier container) ----
  _buildParachute() {
    const chuteGroup = new THREE.Group();
    const chuteMat = new THREE.MeshStandardMaterial({
      color: 0xef233c,
      roughness: 0.8,
      side: THREE.DoubleSide,
    });
    const chuteMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.5, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.4),
      chuteMat,
    );
    chuteMesh.scale.set(1.8, 0.6, 0.7); // Stretch horizontally, squash to make a rectangular canopy
    chuteMesh.position.y = 2.2; // High above skier
    chuteGroup.add(chuteMesh);

    // Strings
    const stringMat = new THREE.LineBasicMaterial({ color: 0x2b2d42 });
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      // Calculate rim position considering the canopy scale
      const rimRadius = 1.5 * Math.sin(Math.PI * 0.4);
      const px = Math.cos(angle) * rimRadius * 1.8;
      const pz = Math.sin(angle) * rimRadius * 0.7;
      const py = 2.2 + 1.5 * Math.cos(Math.PI * 0.4) * 0.6; // mesh Y + scaled rim Y

      const points = [
        new THREE.Vector3(0, 0.3, 0), // from skier hands/shoulders
        new THREE.Vector3(px, py, pz), // to parachute rim
      ];
      const lineGeo = new THREE.BufferGeometry().setFromPoints(points);
      const string = new THREE.Line(lineGeo, stringMat);
      chuteGroup.add(string);
    }

    chuteGroup.visible = false;
    chuteGroup.scale.setScalar(0.8);
    return chuteGroup;
  }
  setTrailsVisible(visible) {
    this._trailsVisible = visible;
    if (this._leftTrail) this._leftTrail.visible = this._trailsVisible;
    if (this._rightTrail) this._rightTrail.visible = this._trailsVisible;
  }

  clearTrails() {
    this._trailVertCount = 0;
    this._lastLeftPoint = null;
    this._lastRightPoint = null;
    if (this._leftTrail) {
      this._leftTrail.geometry.setDrawRange(0, 0);
      this._leftTrail.geometry.attributes.position.clearUpdateRanges();
      this._leftTrail.geometry.attributes.position.needsUpdate = true;
    }
    if (this._rightTrail) {
      this._rightTrail.geometry.setDrawRange(0, 0);
      this._rightTrail.geometry.attributes.position.clearUpdateRanges();
      this._rightTrail.geometry.attributes.position.needsUpdate = true;
    }
  }
}
