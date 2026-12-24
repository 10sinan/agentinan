// What the strange events (strange.js) add to the map: the sun's twin with the planets' ghosts, and the sun's eye.
// Both are made once, hidden until their event, and only looked at: they can't be clicked.
import * as THREE from 'three';

const inverse = (out, c) => out.setRGB(1 - Math.min(1, c.r), 1 - Math.min(1, c.g), 1 - Math.min(1, c.b));
const MAX_GHOSTS = 60;

// a second, negative solar system beside the first one, mirrored
export function makeTwin(scene, glow, surface) {
  const group = new THREE.Group();
  group.visible = false;
  const sun = new THREE.Mesh(new THREE.SphereGeometry(30, 40, 28), new THREE.MeshBasicMaterial({ map: surface, transparent: true, opacity: 0, fog: false }));
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  const ghosts = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 20, 14),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
    MAX_GHOSTS,
  );
  ghosts.frustumCulled = false;
  group.add(sun, halo, ghosts);
  scene.add(group);
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  return {
    group,
    // a: 0 hidden … 1 there; planets: [{ group, size, color }]; right: the direction it stands in (flat, length 1)
    update(a, { planets = [], right, far, color, scale } = {}) {
      group.visible = a > 0;
      if (!group.visible) return;
      group.position.copy(right).multiplyScalar(far * (1.3 - 0.3 * a)); // drifts closer as it appears
      group.position.y = 40;
      inverse(sun.material.color, color).multiplyScalar(1.05); // dimmer than the sun: the planets near it keep their colours
      sun.material.opacity = a * 0.9;
      sun.scale.setScalar(scale);
      halo.material.color.copy(sun.material.color);
      halo.material.opacity = a * 0.4;
      halo.scale.setScalar(150 * scale);
      ghosts.material.opacity = a * 0.4;
      let n = 0;
      for (const p of planets) {
        if (n === MAX_GHOSTS) break;
        const at = p.group.position;
        ghosts.setMatrixAt(n, m.makeScale(p.size, p.size, p.size).setPosition(-at.x, at.y, at.z));
        ghosts.setColorAt(n++, inverse(c, p.color));
      }
      ghosts.count = n;
      ghosts.instanceMatrix.needsUpdate = true;
      if (ghosts.instanceColor) ghosts.instanceColor.needsUpdate = true;
    },
  };
}

function eyeTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#efe6ea';
  g.fillRect(0, 0, 1024, 512);
  const x = 256; // the point of the sphere that faces +z
  const y = 256;
  // veins run toward the iris
  g.strokeStyle = 'rgba(190,40,70,0.35)';
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    g.lineWidth = 1 + (i % 3);
    g.beginPath();
    g.moveTo(x + Math.cos(a) * 210, y + Math.sin(a) * 210);
    g.quadraticCurveTo(x + Math.cos(a + 0.2) * 150, y + Math.sin(a + 0.2) * 150, x + Math.cos(a) * 105, y + Math.sin(a) * 105);
    g.stroke();
  }
  const iris = g.createRadialGradient(x, y, 20, x, y, 92);
  iris.addColorStop(0, '#ffe08a');
  iris.addColorStop(0.45, '#ff7a2e');
  iris.addColorStop(0.9, '#7a1f5c');
  iris.addColorStop(1, '#16050f');
  g.fillStyle = iris;
  g.beginPath();
  g.arc(x, y, 92, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#020104';
  g.beginPath();
  g.ellipse(x, y, 18, 70, 0, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// An eyeball a little bigger than the sun (radius 30). Squashed flat it lies inside the sun, so the sun's surface
// opens and closes over it like lids.
export function makeEye(parent) {
  const lids = new THREE.Group(); // faces the camera; its height is how far the eye is open
  lids.visible = false;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(33, 48, 32), new THREE.MeshBasicMaterial({ color: '#c9c4cc', fog: false }));
  lids.add(ball);
  parent.add(lids);
  return {
    group: lids,
    // open: 0..1; yaw, pitch: where the pointer is, in radians to the right and down
    update(open, { camera, yaw = 0, pitch = 0, scale = 1, dt = 0 } = {}) {
      lids.visible = open > 0.02;
      if (!lids.visible) return;
      if (!ball.material.map) {
        ball.material.map = eyeTexture(); // painted when it is first needed
        ball.material.needsUpdate = true;
      }
      const k = Math.min(1, dt * 7);
      ball.rotation.y += (yaw - ball.rotation.y) * k;
      ball.rotation.x += (pitch - ball.rotation.x) * k;
      lids.quaternion.copy(camera.quaternion);
      lids.scale.set(scale, scale * open * 0.82, scale); // at 0.82 the lids still show above and below
    },
  };
}
