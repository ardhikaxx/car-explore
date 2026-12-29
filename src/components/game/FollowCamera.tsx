"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useGameStore, vehicleTelemetry, vehicleVisualRef } from "@/src/systems/gameStore";
import { getTerrainHeight } from "@/src/world/terrainMath";

const tmpCarPos = new THREE.Vector3();
const tmpCarQuat = new THREE.Quaternion();
const tmpCarFwd = new THREE.Vector3();
const tmpCarRight = new THREE.Vector3();
const tmpCarUp = new THREE.Vector3();
const tmpTarget = new THREE.Vector3();
const tmpDesired = new THREE.Vector3();
const tmpRayDir = new THREE.Vector3();
const tmpLocalOffset = new THREE.Vector3();
const tmpLookLocal = new THREE.Vector3();
const tmpHeadQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler(0, 0, 0, "YXZ");
const tmpHorizonQuat = new THREE.Quaternion();
const tmpWorldUp = new THREE.Vector3(0, 1, 0);

export function FollowCamera() {
  const { camera, gl } = useThree();
  const { world, rapier } = useRapier();

  const phase = useGameStore((s) => s.phase);
  const cameraMode = useGameStore((s) => s.settings.cameraMode);
  const cameraDistance = useGameStore((s) => s.settings.cameraDistance);
  const adjustCameraDistance = useGameStore((s) => s.adjustCameraDistance);

  // Smooth camera state refs
  const smoothPos = useRef(new THREE.Vector3(0, 4.5, 9));
  const smoothLook = useRef(new THREE.Vector3(0, 2.0, 0));
  const initialized = useRef(false);
  const menuOrbitAngle = useRef(0.55);
  const smoothYaw = useRef(0);
  const lagDist = useRef(0);
  const prevMode = useRef(cameraMode);
  const cockpitQuat = useRef(new THREE.Quaternion());
  const headInertia = useRef(new THREE.Vector3());

  // Interactive mouse drag orbit offsets
  const dragging = useRef(false);
  const lastMouse = useRef({ x: 0, y: 0 });
  const orbitYawOffset = useRef(0);
  const orbitPitchOffset = useRef(0);
  const lastDragTime = useRef(0);

  // Mouse drag & scroll wheel listeners on canvas
  useEffect(() => {
    const dom = gl.domElement;

    const onPointerDown = (e: PointerEvent) => {
      if (useGameStore.getState().phase !== "playing") return;
      if (e.button !== 0 && e.button !== 2) return;
      dragging.current = true;
      lastMouse.current = { x: e.clientX, y: e.clientY };
      lastDragTime.current = performance.now();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragging.current) return;
      const dx = e.clientX - lastMouse.current.x;
      const dy = e.clientY - lastMouse.current.y;
      lastMouse.current = { x: e.clientX, y: e.clientY };
      lastDragTime.current = performance.now();

      orbitYawOffset.current -= dx * 0.0055;
      orbitPitchOffset.current = THREE.MathUtils.clamp(
        orbitPitchOffset.current + dy * 0.004,
        -0.24,
        0.58
      );
    };

    const onPointerUp = () => {
      dragging.current = false;
    };

    const onWheel = (e: WheelEvent) => {
      if (useGameStore.getState().phase !== "playing") return;
      e.preventDefault();
      adjustCameraDistance(Math.sign(e.deltaY) * 0.35);
    };

    dom.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      dom.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("wheel", onWheel);
    };
  }, [gl, adjustCameraDistance]);

  useFrame((_, delta) => {
    if (phase === "paused") return;
    const dt = Math.min(delta, 0.05);

    tmpCarPos.set(vehicleTelemetry.x, vehicleTelemetry.y, vehicleTelemetry.z);
    tmpCarQuat.set(
      vehicleTelemetry.qx,
      vehicleTelemetry.qy,
      vehicleTelemetry.qz,
      vehicleTelemetry.qw
    );
    tmpCarFwd.set(0, 0, -1).applyQuaternion(tmpCarQuat);
    tmpCarRight.set(1, 0, 0).applyQuaternion(tmpCarQuat);
    tmpCarUp.set(0, 1, 0).applyQuaternion(tmpCarQuat);

    // Reset drag look & snap cleanly when switching in/out of cockpit POV
    if (prevMode.current !== cameraMode) {
      prevMode.current = cameraMode;
      orbitYawOffset.current = 0;
      orbitPitchOffset.current = 0;
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.near = cameraMode === "cockpit" ? 0.08 : 0.25;
        camera.updateProjectionMatrix();
      }
      if (cameraMode === "cockpit") {
        cockpitQuat.current.copy(tmpCarQuat);
      }
    }

    // Flat horizontal heading of vehicle
    const horizFwdLen = Math.hypot(tmpCarFwd.x, tmpCarFwd.z);
    const carYaw =
      horizFwdLen > 0.05
        ? Math.atan2(-tmpCarFwd.x, -tmpCarFwd.z)
        : smoothYaw.current;

    // 1. CINEMATIC MAIN MENU ORBIT AROUND PARKED MRZR ON THE GOLDEN-HOUR TRAIL
    if (phase === "menu" || phase === "loading") {
      camera.up.set(0, 1, 0);
      if (camera instanceof THREE.PerspectiveCamera && camera.near < 0.2) {
        camera.near = 0.25;
        camera.updateProjectionMatrix();
      }
      menuOrbitAngle.current += dt * 0.14;
      const dist = 6.2;
      const ang = menuOrbitAngle.current;
      // Offset vehicle slightly right of center so left-aligned Main Menu title breathes cleanly!
      tmpTarget.set(tmpCarPos.x - 0.65, tmpCarPos.y + 0.55, tmpCarPos.z - 0.4);
      tmpDesired.set(
        tmpCarPos.x + Math.sin(ang) * dist,
        tmpCarPos.y + 1.85 + Math.sin(ang * 0.7) * 0.35,
        tmpCarPos.z + Math.cos(ang) * dist
      );
      const minG = getTerrainHeight(tmpDesired.x, tmpDesired.z) + 0.9;
      if (tmpDesired.y < minG) tmpDesired.y = minG;

      if (!initialized.current) {
        smoothPos.current.copy(tmpDesired);
        smoothLook.current.copy(tmpTarget);
        smoothYaw.current = carYaw;
        initialized.current = true;
      } else {
        smoothPos.current.lerp(tmpDesired, 1 - Math.exp(-3.5 * dt));
        smoothLook.current.lerp(tmpTarget, 1 - Math.exp(-4.5 * dt));
      }

      camera.position.copy(smoothPos.current);
      camera.lookAt(smoothLook.current);
      return;
    }

    // 2. ACTIVE THIRD-PERSON FOLLOW CAMERA (PLAYING MODE)
    // Auto-recenter user mouse drag softly once vehicle is moving
    const now = performance.now();
    if (!dragging.current && now - lastDragTime.current > 2200 && Math.abs(vehicleTelemetry.forwardSpeedMs) > 1.2) {
      orbitYawOffset.current = THREE.MathUtils.lerp(orbitYawOffset.current, 0, 1 - Math.exp(-2.6 * dt));
      orbitPitchOffset.current = THREE.MathUtils.lerp(orbitPitchOffset.current, 0, 1 - Math.exp(-2.6 * dt));
    }

    // Shortest-angle smooth yaw follow with subtle cornering lag
    let yawDiff = carYaw - smoothYaw.current;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    // Slightly looser yaw follow at speed for cinematic swing feel
    const yawFollowRate = cameraMode === "cinematic" ? 3.2 : 5.4;
    smoothYaw.current += yawDiff * (1 - Math.exp(-yawFollowRate * dt));

    // Acceleration / speed dynamic pullback lag (bounded cleanly so vehicle stays heroically framed)
    const speedRatio = Math.min(1, vehicleTelemetry.speedKmh / 75);
    const targetLag =
      speedRatio * 0.65 + vehicleTelemetry.throttle * 0.25 - vehicleTelemetry.brake * 0.22;
    lagDist.current = THREE.MathUtils.lerp(lagDist.current, targetLag, 1 - Math.exp(-4.5 * dt));

    if (cameraMode === "cockpit") {
      // FIRST-PERSON DRIVER POV INSIDE UK_MRZR CABIN
      // Read the exact frame-synced rendered MRZR world matrix so there is ZERO
      // velocity lag between cabin geometry and driver eyes even at 75+ km/h!
      const visObj = vehicleVisualRef.current;
      if (visObj) {
        visObj.updateWorldMatrix(true, false);
        visObj.getWorldPosition(tmpCarPos);
        visObj.getWorldQuaternion(tmpCarQuat);
        tmpCarFwd.set(0, 0, -1).applyQuaternion(tmpCarQuat);
      }

      const lookYaw = THREE.MathUtils.clamp(orbitYawOffset.current, -1.35, 1.35);
      const lookPitch = THREE.MathUtils.clamp(-orbitPitchOffset.current, -0.32, 0.42);

      // Subtle physical head inertia under acceleration, braking, and cornering (strictly bounded inside cabin)
      const targetInertiaX = THREE.MathUtils.clamp(
        -vehicleTelemetry.steer * speedRatio * 0.032,
        -0.035,
        0.035
      );
      const targetInertiaZ = THREE.MathUtils.clamp(
        vehicleTelemetry.throttle * 0.018 - vehicleTelemetry.brake * 0.03,
        -0.035,
        0.022
      );
      headInertia.current.x = THREE.MathUtils.lerp(
        headInertia.current.x,
        targetInertiaX,
        1 - Math.exp(-9 * dt)
      );
      headInertia.current.z = THREE.MathUtils.lerp(
        headInertia.current.z,
        targetInertiaZ,
        1 - Math.exp(-9 * dt)
      );

      // Seated driver eye coordinates cleanly IN FRONT of the B-pillar rollbar & centered behind the MRZR steering wheel:
      // x = -0.255 (steering wheel center), y = 0.64 (eye level through open windshield), z = -0.25 (front seat eye plane)
      tmpLocalOffset.set(
        -0.255 + headInertia.current.x,
        0.64,
        -0.25 + headInertia.current.z
      );
      tmpDesired.copy(tmpLocalOffset).applyQuaternion(tmpCarQuat).add(tmpCarPos);

      // Blend chassis tilt with gentle horizon stabilization so off-road bumps feel visceral without nausea
      const liveCarYaw =
        Math.hypot(tmpCarFwd.x, tmpCarFwd.z) > 0.05
          ? Math.atan2(-tmpCarFwd.x, -tmpCarFwd.z)
          : carYaw;
      tmpHorizonQuat.setFromAxisAngle(tmpWorldUp, liveCarYaw);
      tmpHeadQuat.copy(tmpCarQuat).slerp(tmpHorizonQuat, 0.25);
      cockpitQuat.current.slerp(tmpHeadQuat, 1 - Math.exp(-22 * dt));

      // Apply free-look driver head turn (mouse drag) + natural look-into-turn anticipation
      const turnLook = vehicleTelemetry.steer * speedRatio * 0.11;
      tmpEuler.set(lookPitch - 0.05, lookYaw + turnLook, 0, "YXZ");
      tmpHeadQuat.setFromEuler(tmpEuler);
      tmpLookLocal.set(0, 0, -14).applyQuaternion(tmpHeadQuat).applyQuaternion(cockpitQuat.current);
      tmpTarget.copy(tmpDesired).add(tmpLookLocal);

      camera.position.copy(tmpDesired);
      camera.up.copy(tmpWorldUp).applyQuaternion(cockpitQuat.current).normalize();
      camera.lookAt(tmpTarget);

      if (camera instanceof THREE.PerspectiveCamera) {
        const targetFov = 70 + speedRatio * 7;
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-6 * dt));
          camera.updateProjectionMatrix();
        }
      }
      return;
    }

    // Restore world-up vector for all exterior cameras
    camera.up.set(0, 1, 0);

    if (cameraMode === "hood") {
      // High hood / expedition forward view (optional via C key)
      tmpDesired
        .copy(tmpCarPos)
        .addScaledVector(tmpCarFwd, 0.35)
        .add(new THREE.Vector3(0, 1.38, 0));
      tmpTarget
        .copy(tmpCarPos)
        .addScaledVector(tmpCarFwd, 16)
        .add(new THREE.Vector3(0, 0.95, 0));

      smoothPos.current.lerp(tmpDesired, 1 - Math.exp(-16 * dt));
      smoothLook.current.lerp(tmpTarget, 1 - Math.exp(-14 * dt));
      camera.position.copy(smoothPos.current);
      camera.lookAt(smoothLook.current);
      return;
    }

    // Third-person chase / far / cinematic geometry parameters
    const modeDistMult =
      cameraMode === "far" ? 1.34 : cameraMode === "cinematic" ? 0.92 : 1.0;
    const baseHeight =
      cameraMode === "far" ? 3.35 : cameraMode === "cinematic" ? 1.88 : 2.58;

    const effDist = cameraDistance * modeDistMult + lagDist.current;
    const totalYaw = smoothYaw.current + orbitYawOffset.current;

    // Behind direction (+sin(yaw), +cos(yaw) since forward is (-sin(yaw), -cos(yaw)))
    const backX = Math.sin(totalYaw);
    const backZ = Math.cos(totalYaw);

    // Pitch elevation adapts to terrain slope so uphill/downhill sightlines stay clear!
    const slopePitch = THREE.MathUtils.clamp(-tmpCarFwd.y * 0.55, -0.35, 0.42);
    const pitch = THREE.MathUtils.clamp(
      Math.atan2(baseHeight, effDist) + orbitPitchOffset.current + slopePitch,
      0.14,
      0.92
    );

    const horizDist = Math.cos(pitch) * effDist;
    const vertDist = Math.sin(pitch) * effDist;

    // Aim slightly ahead of vehicle at roof height so the entire MRZR + all 4 wheels sit comfortably in lower-center third
    tmpTarget.set(
      tmpCarPos.x - backX * 2.2,
      tmpCarPos.y + 0.72,
      tmpCarPos.z - backZ * 2.2
    );

    tmpDesired.set(
      tmpCarPos.x + backX * horizDist,
      tmpCarPos.y + 0.72 + vertDist,
      tmpCarPos.z + backZ * horizDist
    );

    // --- CAMERA COLLISION DETECTION (Trees, Boulders & Terrain) ---
    const pivotOrigin = new THREE.Vector3(tmpCarPos.x, tmpCarPos.y + 1.0, tmpCarPos.z);
    tmpRayDir.copy(tmpDesired).sub(pivotOrigin);
    const desiredLen = tmpRayDir.length();
    if (desiredLen > 0.5) {
      tmpRayDir.divideScalar(desiredLen);
      const camRay = new rapier.Ray(
        { x: pivotOrigin.x, y: pivotOrigin.y, z: pivotOrigin.z },
        { x: tmpRayDir.x, y: tmpRayDir.y, z: tmpRayDir.z }
      );
      const hit = world.castRay(camRay, desiredLen, true);
      if (hit && hit.timeOfImpact > 1.35 && hit.timeOfImpact < desiredLen - 0.1) {
        // Pull camera smoothly inside obstacle with safe 0.55m clearance buffer
        const safeDist = Math.max(1.85, hit.timeOfImpact - 0.55);
        tmpDesired.copy(pivotOrigin).addScaledVector(tmpRayDir, safeDist);
      }
    }

    // Terrain height floor clamp so camera never penetrates hills or embankments
    const groundAtCam = getTerrainHeight(tmpDesired.x, tmpDesired.z);
    const minCamY = groundAtCam + 0.78;
    if (tmpDesired.y < minCamY) {
      tmpDesired.y = minCamY;
    }

    if (!initialized.current) {
      smoothPos.current.copy(tmpDesired);
      smoothLook.current.copy(tmpTarget);
      initialized.current = true;
    } else {
      // Track vehicle velocity closely (so car never shrinks away at high speed) while preserving smooth damping
      const posDamp = 1 - Math.exp(-16.5 * dt);
      const lookDamp = 1 - Math.exp(-18.0 * dt);
      smoothPos.current.lerp(tmpDesired, posDamp);
      smoothLook.current.lerp(tmpTarget, lookDamp);
    }

    // Dynamic subtle FOV stretch at higher speeds for visceral off-road sensation
    if (camera instanceof THREE.PerspectiveCamera) {
      const targetFov = 54 + speedRatio * 9;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-4 * dt));
        camera.updateProjectionMatrix();
      }
    }

    camera.position.copy(smoothPos.current);
    camera.lookAt(smoothLook.current);
  });

  return null;
}
