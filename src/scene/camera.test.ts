import { describe, expect, it } from "vitest";
import { PerspectiveCamera } from "three";
import { CAMERA_FOV, createCameraRig } from "./camera";

describe("createCameraRig", () => {
  it("creates a FOV 38 camera placed at the attract view", () => {
    const rig = createCameraRig();
    expect(rig.camera.fov).toBe(CAMERA_FOV);
    expect(rig.view).toBe("attract");
    expect(rig.camera.position.toArray()).toEqual([0.75, 1.62, 3.15]);
  });

  it("glides into the play view and toggles back", () => {
    const rig = createCameraRig(new PerspectiveCamera());
    rig.setView("play");
    const mouse = { x: 0, y: 0 };
    for (let i = 0; i < 600; i++) rig.update(mouse, 1 / 60, 0);
    const p = rig.camera.position;
    expect(p.x).toBeCloseTo(0.1, 3);
    expect(p.y).toBeCloseTo(1.53, 3);
    expect(p.z).toBeCloseTo(1.12, 3);
    expect(rig.toggleView()).toBe("attract");
  });

  it("leaves the camera untouched when fixed", () => {
    const rig = createCameraRig();
    rig.camera.position.set(9, 9, 9);
    rig.setFixed(true);
    rig.setView("play");
    rig.addShake(0.01);
    rig.update({ x: 1, y: 1 }, 0.05, 3);
    expect(rig.camera.position.toArray()).toEqual([9, 9, 9]);
  });

  it("shake offsets the camera briefly and then settles", () => {
    const rig = createCameraRig();
    rig.addShake(0.01);
    rig.update({ x: 0, y: 0 }, 1 / 60, 0.1);
    const shaken = rig.camera.position.clone();
    for (let i = 0; i < 60; i++) rig.update({ x: 0, y: 0 }, 1 / 60, 0.1 + i / 60);
    const settled = rig.camera.position;
    // At t≈1.1 s the attract drift has moved x slightly, so compare to the shake bound only.
    expect(shaken.distanceTo(settled)).toBeLessThan(0.05);
    rig.update({ x: 0, y: 0 }, 1 / 60, 2);
    const before = rig.camera.position.clone();
    rig.update({ x: 0, y: 0 }, 1e-9, 2);
    expect(rig.camera.position.distanceTo(before)).toBeLessThan(1e-6);
  });
  it("exposes playProgress that follows the view glide and snaps exactly", () => {
    const rig = createCameraRig(new PerspectiveCamera());
    expect(rig.playProgress).toBe(0);
    rig.setView("play");
    rig.update({ x: 0, y: 0 }, 0.1, 0);
    expect(rig.playProgress).toBeGreaterThan(0);
    expect(rig.playProgress).toBeLessThan(1);
    rig.snap(0);
    expect(rig.playProgress).toBe(1);
    rig.setView("attract");
    rig.snap(0);
    expect(rig.playProgress).toBe(0);
  });
});
