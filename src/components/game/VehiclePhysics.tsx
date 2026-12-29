"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  CuboidCollider,
  RigidBody,
  useBeforePhysicsStep,
  useRapier,
  type RapierRigidBody,
} from "@react-three/rapier";
import { useGameStore, vehicleTelemetry } from "@/src/systems/gameStore";
import { inputManager } from "@/src/systems/inputManager";
import {
  PLAYABLE_RADIUS,
  getNearestRoadSpawn,
  getStartSpawn,
  getSurfaceType,
  getWaterDepthAt,
} from "@/src/world/terrainMath";
import type { SurfaceType, VehicleInputState } from "@/src/types/game";
import { CHASSIS_GROUND_OFFSET, Vehicle, WHEEL_RADIUS } from "@/src/components/game/Vehicle";

interface WheelConfig {
  label: string;
  // Local attachment point in RigidBody coordinates (where ray starts high inside wheel well)
  rayOrigin: THREE.Vector3;
  // Rest hub Y in RigidBody space (= 0.322 - CHASSIS_GROUND_OFFSET = -0.298)
  restHubY: number;
  isFront: boolean;
  isLeft: boolean;
}

// Exact wheel coordinates derived from UK_MRZR.glb rotated +90 deg Y and shifted +0.09m Z
const WHEEL_CONFIGS: WheelConfig[] = [
  { label: "FL", rayOrigin: new THREE.Vector3(-0.611, 0.20, -1.234), restHubY: -0.298, isFront: true, isLeft: true },
  { label: "FR", rayOrigin: new THREE.Vector3(0.608, 0.20, -1.234), restHubY: -0.298, isFront: true, isLeft: false },
  { label: "RL", rayOrigin: new THREE.Vector3(-0.590, 0.20, 1.234), restHubY: -0.298, isFront: false, isLeft: true },
  { label: "RR", rayOrigin: new THREE.Vector3(0.586, 0.20, 1.234), restHubY: -0.298, isFront: false, isLeft: false },
];

// Suspension & Off-Road UTV (Polaris MRZR 4 ~980kg) Tuning Parameters
const VEHICLE_MASS = 980;
const RAY_ORIGIN_Y = 0.20;
const NOMINAL_GROUND_DIST = RAY_ORIGIN_Y + CHASSIS_GROUND_OFFSET; // 0.82m at exact ride height
const REST_SAG = 0.16; // spring equilibrium sag under vehicle weight
const MAX_EXTENSION_DIST = NOMINAL_GROUND_DIST + 0.24; // wheel droop travel below ride height (1.06m)
const SPRING_K = (VEHICLE_MASS * 9.81 * 0.25) / REST_SAG; // ~15,021 N/m per corner
const DAMPER_C = 2150; // critically balanced off-road shock damping (N*s/m)
const ANTI_ROLL_K = 4800; // composed off-road body roll control in sharp turns

const MAX_FORWARD_SPEED = 22.0; // ~79 km/h off-road top speed
const MAX_REVERSE_SPEED = 7.5; // ~27 km/h reverse
const ENGINE_FORCE_PEAK = 6200; // weighty, progressive, controllable AWD off-road torque
const BRAKE_FORCE_PEAK = 11500;
const HANDBRAKE_REAR_FORCE = 9500;

const SURFACE_PROPS: Record<
  SurfaceType,
  { grip: number; drag: number; latStiff: number }
> = {
  road: { grip: 1.0, drag: 0.018, latStiff: 7.4 },
  gravel: { grip: 0.88, drag: 0.028, latStiff: 6.1 },
  grass: { grip: 0.86, drag: 0.032, latStiff: 5.8 },
  forest: { grip: 0.82, drag: 0.038, latStiff: 5.4 },
  mud: { grip: 0.64, drag: 0.095, latStiff: 3.9 },
  water: { grip: 0.72, drag: 0.135, latStiff: 4.5 },
};

// Reusable scratch objects (zero per-frame heap allocations inside physics step!)
const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpLinVel = new THREE.Vector3();
const tmpAngVel = new THREE.Vector3();
const tmpUp = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpForward = new THREE.Vector3();
const tmpDown = new THREE.Vector3();
const tmpRayStart = new THREE.Vector3();
const tmpContact = new THREE.Vector3();
const tmpRelPos = new THREE.Vector3();
const tmpWheelVel = new THREE.Vector3();
const tmpCross = new THREE.Vector3();
const tmpWheelFwd = new THREE.Vector3();
const tmpWheelRight = new THREE.Vector3();
const tmpImpulse = new THREE.Vector3();
const tmpHitNormal = new THREE.Vector3();
const tmpInput: VehicleInputState = { throttle: 0, brake: 0, steer: 0, handbrake: false };

export function VehiclePhysics() {
  const bodyRef = useRef<RapierRigidBody>(null);
  const { rapier } = useRapier();

  const resetCounter = useGameStore((s) => s.resetCounter);
  const resetMode = useGameStore((s) => s.resetMode);

  const startSpawn = useMemo(() => getStartSpawn(), []);

  // Persistent mutable state for wheel simulation
  const prevCompressions = useRef<[number, number, number, number]>([
    REST_SAG,
    REST_SAG,
    REST_SAG,
    REST_SAG,
  ]);
  const currentSteer = useRef(0);
  const wheelSpins = useRef<[number, number, number, number]>([0, 0, 0, 0]);
  const wheelVisualY = useRef<[number, number, number, number]>([0, 0, 0, 0]);
  const smoothRpm = useRef(920);
  const reverseEngaged = useRef(false);
  const upsideDownSec = useRef(0);
  const lastResetSeen = useRef(resetCounter);

  // Teleport / reset vehicle cleanly to spawn or nearest trail point
  const resetVehicle = useCallback(
    (mode: "start" | "nearest") => {
      const body = bodyRef.current;
      if (!body) return;
      const t = body.translation();
      const spawn = mode === "start" ? getStartSpawn() : getNearestRoadSpawn(t.x, t.z);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spawn.yaw);

      body.setTranslation({ x: spawn.position[0], y: spawn.position[1], z: spawn.position[2] }, true);
      body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);

      prevCompressions.current = [REST_SAG, REST_SAG, REST_SAG, REST_SAG];
      currentSteer.current = 0;
      reverseEngaged.current = false;
      upsideDownSec.current = 0;

      vehicleTelemetry.x = spawn.position[0];
      vehicleTelemetry.y = spawn.position[1];
      vehicleTelemetry.z = spawn.position[2];
      vehicleTelemetry.qx = q.x;
      vehicleTelemetry.qy = q.y;
      vehicleTelemetry.qz = q.z;
      vehicleTelemetry.qw = q.w;
      vehicleTelemetry.speedKmh = 0;
      vehicleTelemetry.forwardSpeedMs = 0;
      vehicleTelemetry.gear = "N";
      vehicleTelemetry.rpm = 920;
    },
    []
  );

  // Trigger reset whenever store resetCounter increments
  useEffect(() => {
    if (resetCounter !== lastResetSeen.current) {
      lastResetSeen.current = resetCounter;
      resetVehicle(resetMode);
    }
  }, [resetCounter, resetMode, resetVehicle]);

  // Initialize telemetry to start spawn on mount so FollowCamera starts aimed cleanly at MRZR
  useEffect(() => {
    vehicleTelemetry.x = startSpawn.position[0];
    vehicleTelemetry.y = startSpawn.position[1];
    vehicleTelemetry.z = startSpawn.position[2];
  }, [startSpawn]);

  useBeforePhysicsStep((world) => {
    const body = bodyRef.current;
    if (!body) return;

    const storeState = useGameStore.getState();
    const currentPhase = storeState.phase;
    if (currentPhase === "paused" || currentPhase === "loading") return;

    const dt = Math.min(world.timestep || 1 / 60, 1 / 30);

    // Read body transform & velocities
    const pos = body.translation();
    const rot = body.rotation();
    const lv = body.linvel();
    const av = body.angvel();

    tmpPos.set(pos.x, pos.y, pos.z);
    tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
    tmpLinVel.set(lv.x, lv.y, lv.z);
    tmpAngVel.set(av.x, av.y, av.z);

    tmpUp.set(0, 1, 0).applyQuaternion(tmpQuat).normalize();
    tmpDown.copy(tmpUp).negate();
    tmpRight.set(1, 0, 0).applyQuaternion(tmpQuat).normalize();
    tmpForward.set(0, 0, -1).applyQuaternion(tmpQuat).normalize();

    // Sample inputs only when playing; hold gently parked in Main Menu
    if (currentPhase === "playing") {
      inputManager.sample(tmpInput);
    } else {
      tmpInput.throttle = 0;
      tmpInput.brake = 0;
      tmpInput.steer = 0;
      tmpInput.handbrake = true;
    }

    const forwardSpeed = tmpLinVel.dot(tmpForward);
    const absSpeed = Math.abs(forwardSpeed);
    const speedKmh = absSpeed * 3.6;

    // Speed-sensitive smooth steering angle
    const sens = storeState.settings.steeringSensitivity;
    const speedSteerScale = THREE.MathUtils.lerp(1.0, 0.42, Math.min(1, speedKmh / 78));
    const maxSteerRad = 0.56 * speedSteerScale; // ~32 deg low speed -> ~13.5 deg high speed
    const targetSteer = tmpInput.steer * maxSteerRad;
    const steerRate =
      Math.abs(targetSteer) > Math.abs(currentSteer.current)
        ? 5.8 * sens
        : 8.5; // crisp return-to-center
    currentSteer.current = THREE.MathUtils.lerp(
      currentSteer.current,
      targetSteer,
      Math.min(1, steerRate * dt)
    );

    // Smart Reverse / Brake logic:
    // - Holding S while moving forward -> strong service brakes
    // - Holding S when nearly stopped (or already reversing) -> reverse gear!
    if (tmpInput.throttle > 0.05 && forwardSpeed > -0.6) {
      reverseEngaged.current = false;
    } else if (tmpInput.brake > 0.1 && forwardSpeed < 0.45) {
      reverseEngaged.current = true;
    } else if (tmpInput.brake < 0.05 && absSpeed < 0.3) {
      reverseEngaged.current = false;
    }

    // Center surface & water detection
    const centerWater = getWaterDepthAt(tmpPos.x, tmpPos.z);
    let dominantSurface: SurfaceType = getSurfaceType(tmpPos.x, tmpPos.z);
    let groundedCount = 0;
    let avgTraction = 0;
    const compressions: [number, number, number, number] = [0, 0, 0, 0];

    // 4-Wheel Independent Raycast Suspension + Pacejka-inspired Tire Forces
    for (let i = 0; i < 4; i++) {
      const cfg = WHEEL_CONFIGS[i];
      const wt = vehicleTelemetry.wheels[i];

      // World-space ray origin (inside upper wheel arch)
      tmpRayStart.copy(cfg.rayOrigin).applyQuaternion(tmpQuat).add(tmpPos);

      const ray = new rapier.Ray(
        { x: tmpRayStart.x, y: tmpRayStart.y, z: tmpRayStart.z },
        { x: tmpDown.x, y: tmpDown.y, z: tmpDown.z }
      );

      const hit = world.castRayAndGetNormal(
        ray,
        MAX_EXTENSION_DIST,
        true,
        undefined,
        undefined,
        undefined,
        body
      );

      // Ackermann front wheel steer angle (inner wheel turns slightly sharper)
      let wheelSteer = 0;
      if (cfg.isFront) {
        const s = currentSteer.current;
        const innerBoost = (s > 0 && cfg.isLeft) || (s < 0 && !cfg.isLeft) ? 1.08 : 0.94;
        wheelSteer = s * innerBoost;
      }
      wt.steerAngle = wheelSteer;

      if (hit && hit.timeOfImpact > 0.05) {
        groundedCount++;
        const hitDist = hit.timeOfImpact;
        tmpHitNormal.set(hit.normal.x, hit.normal.y, hit.normal.z).normalize();

        // Exact world contact point on terrain/rock
        tmpContact.copy(tmpRayStart).addScaledVector(tmpDown, hitDist);
        wt.worldX = tmpContact.x;
        wt.worldY = tmpContact.y;
        wt.worldZ = tmpContact.z;
        wt.grounded = true;

        // Equilibrium occurs when hitDist = NOMINAL_GROUND_DIST (compression = REST_SAG)
        const compression = Math.max(0, REST_SAG + (NOMINAL_GROUND_DIST - hitDist));
        compressions[i] = compression;

        const compVel = (compression - prevCompressions.current[i]) / dt;
        prevCompressions.current[i] = compression;

        // Hooke's law spring + shock damper (strictly non-negative pushing up, capped for stability)
        let suspForce = SPRING_K * compression + DAMPER_C * compVel;
        suspForce = Math.max(0, Math.min(VEHICLE_MASS * 22, suspForce));

        // Visual wheel hub vertical offset so tire bottom kisses exact hit surface!
        const targetLocalHubY = RAY_ORIGIN_Y - hitDist + WHEEL_RADIUS;
        const targetOffsetY = THREE.MathUtils.clamp(
          targetLocalHubY - cfg.restHubY,
          -0.20,
          0.22
        );
        wheelVisualY.current[i] = THREE.MathUtils.lerp(
          wheelVisualY.current[i],
          targetOffsetY,
          Math.min(1, 24 * dt)
        );
        wt.localOffsetY = wheelVisualY.current[i];
        wt.compression = THREE.MathUtils.clamp(compression / 0.38, 0, 1);

        // Apply suspension upward impulse along surface normal blend
        const normUpDot = Math.max(0.4, tmpHitNormal.dot(tmpUp));
        tmpImpulse.copy(tmpUp).multiplyScalar(suspForce * normUpDot * dt);
        body.applyImpulseAtPoint(
          { x: tmpImpulse.x, y: tmpImpulse.y, z: tmpImpulse.z },
          { x: tmpContact.x, y: tmpContact.y, z: tmpContact.z },
          true
        );

        // Surface properties under this specific wheel
        const wSurf = getSurfaceType(tmpContact.x, tmpContact.z);
        wt.surface = wSurf;
        const sProps = SURFACE_PROPS[wSurf];
        avgTraction += sProps.grip;

        // Point velocity at wheel contact patch: v_contact = v_lin + omega x r
        tmpRelPos.copy(tmpContact).sub(tmpPos);
        tmpCross.crossVectors(tmpAngVel, tmpRelPos);
        tmpWheelVel.copy(tmpLinVel).add(tmpCross);

        // Wheel-local forward and right directions (rotated by front steer around chassis up)
        tmpWheelFwd.copy(tmpForward);
        tmpWheelRight.copy(tmpRight);
        if (wheelSteer !== 0) {
          tmpWheelFwd.applyAxisAngle(tmpUp, wheelSteer);
          tmpWheelRight.applyAxisAngle(tmpUp, wheelSteer);
        }
        // Project onto ground tangent plane for clean hill climbing
        tmpWheelFwd.addScaledVector(tmpHitNormal, -tmpWheelFwd.dot(tmpHitNormal)).normalize();
        tmpWheelRight.addScaledVector(tmpHitNormal, -tmpWheelRight.dot(tmpHitNormal)).normalize();

        const vLong = tmpWheelVel.dot(tmpWheelFwd);
        const vLat = tmpWheelVel.dot(tmpWheelRight);

        // --- LONGITUDINAL DRIVE / BRAKE / DRAG ---
        let longForce = 0;
        const driveSplit = cfg.isFront ? 0.45 : 0.55; // AWD 45/55 bias
        const loadFactor = THREE.MathUtils.clamp(suspForce / (VEHICLE_MASS * 2.45), 0.35, 1.45);

        if (tmpInput.handbrake && !cfg.isFront) {
          // Strong rear handbrake lock
          longForce = -Math.sign(vLong) * Math.min(Math.abs(vLong) * 2600, HANDBRAKE_REAR_FORCE * 0.5 * sProps.grip);
        } else if (tmpInput.throttle > 0.02 && !reverseEngaged.current) {
          // Forward acceleration with torque curve tapering smoothly near top speed
          const speedRatio = Math.max(0, forwardSpeed / MAX_FORWARD_SPEED);
          const torqueCurve = Math.max(0, 1.0 - Math.pow(speedRatio, 1.65));
          longForce = ENGINE_FORCE_PEAK * driveSplit * tmpInput.throttle * torqueCurve * sProps.grip * loadFactor;
        } else if (tmpInput.brake > 0.02) {
          if (reverseEngaged.current) {
            // Reverse gear acceleration
            const revRatio = Math.max(0, -forwardSpeed / MAX_REVERSE_SPEED);
            const revCurve = Math.max(0, 1.0 - revRatio * revRatio);
            longForce = -ENGINE_FORCE_PEAK * 0.62 * driveSplit * tmpInput.brake * revCurve * sProps.grip * loadFactor;
          } else {
            // Progressive braking
            longForce = -Math.sign(vLong) * Math.min(Math.abs(vLong) * 3200, BRAKE_FORCE_PEAK * 0.25 * tmpInput.brake * sProps.grip);
          }
        } else {
          // Natural engine braking + rolling resistance
          longForce = -vLong * (95 + sProps.drag * 1800);
        }

        // Hill-hold / clean static rest when parked at near-zero speed
        if (
          tmpInput.throttle < 0.02 &&
          !reverseEngaged.current &&
          (tmpInput.handbrake || (absSpeed < 0.35 && tmpInput.brake < 0.02))
        ) {
          longForce += -vLong * 1450;
        }

        // --- LATERAL TIRE GRIP (Pacejka-like smooth saturation) ---
        const isRearHandbrake = tmpInput.handbrake && !cfg.isFront;
        const latGripMult = isRearHandbrake ? 0.24 : 1.0;
        const maxLatForce = suspForce * 1.18 * sProps.grip * latGripMult;
        // Smooth tanh-like saturation keeps MRZR planted in turns yet slides realistically on mud/handbrake
        const rawLatForce = -vLat * VEHICLE_MASS * 0.25 * sProps.latStiff * latGripMult;
        const latForce = maxLatForce * Math.tanh(rawLatForce / Math.max(1, maxLatForce));

        // Combined friction ellipse cap
        const totalPlanar = Math.hypot(longForce, latForce);
        const maxPlanar = Math.max(1200, suspForce * 1.45 * sProps.grip);
        if (totalPlanar > maxPlanar) {
          const scale = maxPlanar / totalPlanar;
          longForce *= scale;
          // Preserve steering authority slightly over pure throttle
          const latScale = Math.min(1, scale * 1.12);
          tmpImpulse
            .copy(tmpWheelFwd)
            .multiplyScalar(longForce * dt)
            .addScaledVector(tmpWheelRight, latForce * latScale * dt);
        } else {
          tmpImpulse
            .copy(tmpWheelFwd)
            .multiplyScalar(longForce * dt)
            .addScaledVector(tmpWheelRight, latForce * dt);
        }

        // Apply tire force at realistic suspension roll-center height (just slightly below CG)
        // so hard high-speed turns lean naturally (~6-10 deg) and drift on dirt without flipping!
        const forcePointY = tmpPos.y - 0.08;
        body.applyImpulseAtPoint(
          { x: tmpImpulse.x, y: tmpImpulse.y, z: tmpImpulse.z },
          { x: tmpContact.x, y: forcePointY, z: tmpContact.z },
          true
        );

        // Compute slip metric (drives tire dust, mud kickup, and gravel audio!)
        const latSlip = Math.min(1, Math.abs(vLat) / 6.5);
        const throttleSpin =
          tmpInput.throttle > 0.3 && sProps.grip < 0.78
            ? (1 - sProps.grip) * tmpInput.throttle * 1.4
            : 0;
        const brakeSkid =
          (tmpInput.handbrake && !cfg.isFront && absSpeed > 2.0) ||
          (tmpInput.brake > 0.5 && !reverseEngaged.current && absSpeed > 4.5)
            ? 0.85
            : 0;
        wt.slip = Math.min(1, Math.max(latSlip, throttleSpin, brakeSkid));

        // Spin wheel visually according to ground travel + mud wheelspin (locked on rear handbrake!)
        const angularVel = isRearHandbrake
          ? 0
          : (vLong + throttleSpin * 3.8) / WHEEL_RADIUS;
        wheelSpins.current[i] += angularVel * dt;
        wt.spinAngle = wheelSpins.current[i];
      } else {
        // Airborne wheel droops smoothly down
        wt.grounded = false;
        wt.compression = 0;
        wt.slip = 0;
        prevCompressions.current[i] = 0;
        wheelVisualY.current[i] = THREE.MathUtils.lerp(
          wheelVisualY.current[i],
          -0.20,
          Math.min(1, 10 * dt)
        );
        wt.localOffsetY = wheelVisualY.current[i];
        // Slight free-spin deceleration in mid-air
        const freeSpin = tmpInput.throttle > 0.1 ? 14 * tmpInput.throttle : 0;
        wheelSpins.current[i] += freeSpin * dt;
        wt.spinAngle = wheelSpins.current[i];
      }
    }

    // Anti-roll bars + roll-rate damping so MRZR stays planted & controllable over rough ruts and fast bends
    if (groundedCount >= 2) {
      const frontRoll = (compressions[0] - compressions[1]) * ANTI_ROLL_K;
      const rearRoll = (compressions[2] - compressions[3]) * ANTI_ROLL_K;
      const rollRate = tmpAngVel.dot(tmpForward);
      const totalRollTorque = (frontRoll + rearRoll) * 0.65 + rollRate * 750;
      tmpImpulse.copy(tmpForward).multiplyScalar(-totalRollTorque * dt);
      body.applyTorqueImpulse({ x: tmpImpulse.x, y: tmpImpulse.y, z: tmpImpulse.z }, true);
    }

    // Water viscous wading resistance when splashing through forest puddles
    if (centerWater.inWater) {
      const dragCoeff = 140 + centerWater.depth * 1800;
      body.applyImpulse(
        {
          x: -tmpLinVel.x * dragCoeff * dt * 0.015,
          y: 0,
          z: -tmpLinVel.z * dragCoeff * dt * 0.015,
        },
        true
      );
      dominantSurface = "water";
    }

    // Soft forest perimeter guardrail so player never leaves the 320m terrain
    const radialDist = Math.hypot(tmpPos.x, tmpPos.z);
    if (radialDist > PLAYABLE_RADIUS) {
      const nx = -tmpPos.x / radialDist;
      const nz = -tmpPos.z / radialDist;
      const excess = radialDist - PLAYABLE_RADIUS;
      body.applyImpulse(
        {
          x: nx * excess * 420 * dt,
          y: 0,
          z: nz * excess * 420 * dt,
        },
        true
      );
    }

    // Auto-recovery if vehicle falls below world or remains flipped upside down for > 3s
    if (tmpPos.y < -15) {
      resetVehicle("nearest");
      return;
    }
    if (tmpUp.y < 0.25 && absSpeed < 1.2 && currentPhase === "playing") {
      upsideDownSec.current += dt;
      if (upsideDownSec.current > 3.2) {
        resetVehicle("nearest");
        return;
      }
    } else {
      upsideDownSec.current = 0;
    }

    // Automatic 5-speed transmission + expressive engine RPM calculation
    let gear = "N";
    let targetRpm = 900;
    if (reverseEngaged.current && (tmpInput.brake > 0.05 || forwardSpeed < -0.4)) {
      gear = "R";
      targetRpm = 1150 + (speedKmh / 28) * 3900 + tmpInput.brake * 650;
    } else if (speedKmh < 1.0 && tmpInput.throttle < 0.05) {
      gear = "N";
      targetRpm = 900;
    } else {
      const gearBounds = [0, 18, 34, 52, 68, 92];
      let gIdx = 1;
      for (let g = 1; g <= 5; g++) {
        if (speedKmh >= gearBounds[g - 1]) gIdx = g;
      }
      gear = `D${gIdx}`;
      const lo = gearBounds[gIdx - 1];
      const hi = gearBounds[gIdx];
      const frac = THREE.MathUtils.clamp((speedKmh - lo) / Math.max(1, hi - lo), 0, 1);
      targetRpm = 1450 + frac * 4650 + tmpInput.throttle * 520;
    }
    smoothRpm.current = THREE.MathUtils.lerp(
      smoothRpm.current,
      THREE.MathUtils.clamp(targetRpm, 850, 6800),
      Math.min(1, 9 * dt)
    );

    // Publish frame telemetry to zero-allocation shared object
    vehicleTelemetry.x = tmpPos.x;
    vehicleTelemetry.y = tmpPos.y;
    vehicleTelemetry.z = tmpPos.z;
    vehicleTelemetry.qx = tmpQuat.x;
    vehicleTelemetry.qy = tmpQuat.y;
    vehicleTelemetry.qz = tmpQuat.z;
    vehicleTelemetry.qw = tmpQuat.w;
    vehicleTelemetry.vx = tmpLinVel.x;
    vehicleTelemetry.vy = tmpLinVel.y;
    vehicleTelemetry.vz = tmpLinVel.z;
    vehicleTelemetry.forwardSpeedMs = forwardSpeed;
    vehicleTelemetry.speedKmh = speedKmh;
    vehicleTelemetry.rpm = smoothRpm.current;
    vehicleTelemetry.gear = gear;
    vehicleTelemetry.throttle = tmpInput.throttle;
    vehicleTelemetry.brake = tmpInput.brake;
    vehicleTelemetry.steer = tmpInput.steer;
    vehicleTelemetry.handbrake = tmpInput.handbrake;
    vehicleTelemetry.surface = dominantSurface;
    vehicleTelemetry.traction = groundedCount > 0 ? avgTraction / groundedCount : 0;
    vehicleTelemetry.inWater = centerWater.inWater;
    vehicleTelemetry.waterDepth = centerWater.depth;
    vehicleTelemetry.headingRad = Math.atan2(tmpForward.x, tmpForward.z);
    vehicleTelemetry.groundedWheels = groundedCount;
    vehicleTelemetry.upsideDownTime = upsideDownSec.current;
  });

  return (
    <RigidBody
      ref={bodyRef}
      type="dynamic"
      position={startSpawn.position}
      rotation={[0, startSpawn.yaw, 0]}
      colliders={false}
      ccd
      canSleep={false}
      linearDamping={0.14}
      angularDamping={0.48}
      name="mrzr-rigidbody"
    >
      {/* Main lower chassis collider (mass = 980kg, low CG for stable off-road cornering) */}
      <CuboidCollider
        args={[0.74, 0.36, 1.54]}
        position={[0, 0.14, 0]}
        mass={VEHICLE_MASS}
        friction={0.28}
        restitution={0.12}
      />
      {/* Roll-cage protective upper hull collider (prevents terrain clipping if flipped) */}
      <CuboidCollider
        args={[0.62, 0.28, 0.88]}
        position={[0, 0.72, 0.08]}
        mass={1}
        friction={0.4}
        restitution={0.08}
      />

      <Vehicle />
    </RigidBody>
  );
}
