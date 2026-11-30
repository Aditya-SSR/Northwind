import * as THREE from "three";

/**
 * Placeholder vehicle that satisfies the vehicle contract. Used so the
 * director/UI can be built before the real vehicle modules land.
 * Real vehicle modules REPLACE their stub file entirely.
 */
export function createStubVehicle({ length = 10, color = 0xdfe3e8 } = {}) {
  const root = new THREE.Group();
  const shell = new THREE.Mesh(
    new THREE.CapsuleGeometry(length * 0.08, length * 0.8, 8, 24),
    new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.3 })
  );
  shell.rotation.x = Math.PI / 2;
  root.add(shell);
  const engine = new THREE.Mesh(
    new THREE.CylinderGeometry(length * 0.04, length * 0.05, length * 0.2, 24),
    new THREE.MeshStandardMaterial({ color: 0xff5a00, emissive: 0xff5a00, emissiveIntensity: 0.3 })
  );
  engine.rotation.x = Math.PI / 2;
  engine.position.z = -length * 0.35;
  root.add(engine);
  const engineAnchor = new THREE.Object3D();
  engineAnchor.position.copy(engine.position);
  root.add(engineAnchor);

  return {
    root,
    engine,
    engineAnchor,
    length,
    setReveal(p) {
      shell.material.opacity = 1 - 0.7 * p;
      shell.material.transparent = p > 0;
    },
    setThrust(p) {
      engine.material.emissiveIntensity = 0.3 + p * 3;
    },
    update() {},
    dispose() {},
    labels: [],
  };
}
