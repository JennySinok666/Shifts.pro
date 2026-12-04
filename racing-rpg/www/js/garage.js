// ============================================================
//  Garage scene: studio showroom with a turntable
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { buildCar, animateCar, disposeObject } from './carModel.js';
import { renderFrame } from './post.js';
import { studioEnv, canvasTex, noise } from './look.js';

export class Garage {
  constructor(renderer) {
    this.renderer = renderer;
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color('#14151b');
    scene.environment = studioEnv(renderer);
    scene.environmentIntensity = 0.9;
    scene.fog = new THREE.Fog('#14151b', 18, 40);
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 300);
    this.shiftX = 0; this.shiftY = 0;
    this.curShiftX = 0; this.curShiftY = 0;

    scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x202024, 0.5));
    const key = new THREE.SpotLight(0xffffff, 140, 40, 0.6, 0.9, 1.6);
    key.position.set(4, 11, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0004;
    key.shadow.radius = 6;
    scene.add(key);
    const rim = new THREE.SpotLight(0xa8c8ff, 120, 40, 0.6, 0.8, 1.6);
    rim.position.set(-6, 6, -7);
    scene.add(rim);

    // polished concrete floor
    const floorTex = canvasTex(512, 512, (x, w, h) => {
      noise(x, w, h, '#2a2b30', ['#26272c', '#2e2f35', '#232428', '#313238'], 26000, 3);
      x.strokeStyle = '#1c1d21'; x.lineWidth = 3;
      for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * 128, 0); x.lineTo(i * 128, h); x.stroke(); x.beginPath(); x.moveTo(0, i * 128); x.lineTo(w, i * 128); x.stroke(); }
    });
    floorTex.repeat.set(10, 10);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55, metalness: 0.05 }));
    floor.position.y = -0.12;
    floor.receiveShadow = true;
    scene.add(floor);

    // turntable
    const table = new THREE.Mesh(new THREE.CylinderGeometry(3.7, 3.8, 0.12, 72),
      new THREE.MeshStandardMaterial({ color: 0x2c2e33, roughness: 0.6, metalness: 0.4 }));
    table.position.y = -0.06;
    table.receiveShadow = true;
    scene.add(table);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.76, 0.025, 8, 96).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x9ad8ff }));
    ring.position.y = -0.01;
    scene.add(ring);
    this.ring = ring;
    this.table = table;

    // back wall light panels
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * 0.62 + (i / 8) * Math.PI * 1.1;
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 7),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.38, 0.45) }));
      panel.position.set(Math.cos(a) * 19, 3.4, Math.sin(a) * 19);
      panel.lookAt(0, 3.4, 0);
      scene.add(panel);
    }

    this.turn = 0.7;
    this.spinVel = 0.2;
    this.dragging = false;
    this.t = 0;
    this.bindDrag();
  }

  bindDrag() {
    const el = this.renderer.domElement;
    let lastX = 0;
    el.addEventListener('pointerdown', e => { if (!this.active) return; this.dragging = true; lastX = e.clientX; });
    window.addEventListener('pointermove', e => {
      if (!this.dragging) return;
      const dx = e.clientX - lastX; lastX = e.clientX;
      this.turn += dx * 0.012;
      this.spinVel = dx * 0.4;
    });
    window.addEventListener('pointerup', () => { this.dragging = false; });
  }

  setCar(body, paint, items, livery) {
    if (this.car) { this.scene.remove(this.car); disposeObject(this.car); }
    this.car = buildCar(body, paint, items, livery);
    this.scene.add(this.car);
    this.pop = 0.2;
  }

  /** shift the visible car away from UI panels */
  setShift(side) {
    this.shiftX = side === 'right' ? 0.26 : side === 'hint' ? 0.14 : 0;
    this.shiftY = side === 'bottom' ? 0.22 : side === 'select' ? 0.12 : 0;
  }

  resize(w, h) {
    this.w = w; this.h = h;
    this.camera.aspect = w / h;
    const portrait = h > w;
    this.camera.position.set(portrait ? 9.5 : 7.4, portrait ? 3.8 : 2.9, portrait ? 11.5 : 8.8);
    this.camera.lookAt(0, 0.75, 0);
    this.applyOffset();
  }
  applyOffset() {
    if (!this.w) return;
    this.camera.setViewOffset(this.w, this.h, this.curShiftX * this.w, this.curShiftY * this.h, this.w, this.h);
    this.camera.updateProjectionMatrix();
  }

  update(dt) {
    this.t += dt;
    if (!this.dragging) {
      this.spinVel += (0.2 - this.spinVel) * Math.min(1, dt * 1.5);
      this.turn += this.spinVel * dt;
    }
    const k = Math.min(1, dt * 6);
    this.curShiftX += (this.shiftX - this.curShiftX) * k;
    this.curShiftY += (this.shiftY - this.curShiftY) * k;
    this.applyOffset();
    if (this.car) {
      this.car.rotation.y = this.turn;
      if (this.pop > 0) { this.pop -= dt; const s = 1 + Math.max(0, this.pop) * 0.15; this.car.scale.set(s, s, s); }
      animateCar(this.car, dt, 0, Math.sin(this.t * 0.6) * 0.35, this.t);
    }
    this.table.rotation.y = this.turn;
  }

  render() { renderFrame(this.renderer, this.scene, this.camera, { speedBlur: 0, bloom: 0.35, threshold: 3.2, vignette: 0.45, exposure: 1.0 }); }
}
