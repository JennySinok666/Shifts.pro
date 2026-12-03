// ============================================================
//  Garage scene: turntable showroom for the player's car
// ============================================================
import * as THREE from '../vendor/three.min.js';
import { buildCar, animateCar, disposeObject, toon, outline } from './carModel.js';
import { skyTexture } from './track.js';

export class Garage {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.background = skyTexture('#2b1f5c', '#ff8a5b');
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 300);
    this.camera.position.set(6.5, 3.4, 7.5);
    this.camera.lookAt(0, 0.8, 0);
    this.shiftX = 0; this.shiftY = 0;
    this.curShiftX = 0; this.curShiftY = 0;

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x6a5a8a, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 2.0);
    key.position.set(5, 10, 6);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xff9ad5, 1.0);
    rim.position.set(-6, 4, -6);
    this.scene.add(rim);

    // floor + turntable
    const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 48).rotateX(-Math.PI / 2), toon('#3a2f6b'));
    floor.position.y = -0.3;
    this.scene.add(floor);
    const table = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.8, 0.3, 48), toon('#4a4f63'));
    table.position.y = -0.15;
    outline(table, 0.05);
    this.scene.add(table);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.7, 0.06, 8, 64).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x40f0ff }));
    ring.position.y = 0.01;
    this.scene.add(ring);
    this.ring = ring;
    this.table = table;

    // back wall props
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * 0.75 + (i / 6) * Math.PI * 0.9;
      const h = 2 + (i % 3);
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.2, h, 1.2), toon(i % 2 ? '#5a4b9a' : '#6b5bb0'));
      b.position.set(Math.cos(a) * 14, h / 2 - 0.3, Math.sin(a) * 14);
      outline(b, 0.06);
      this.scene.add(b);
    }

    this.turn = 0.6;
    this.spinVel = 0.25;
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

  setCar(body, paint, items) {
    if (this.car) { this.scene.remove(this.car); disposeObject(this.car); }
    this.car = buildCar(body, paint, items);
    this.scene.add(this.car);
    this.pop = 0.25;
  }

  /** shift the visible car away from UI panels. side: 'none' | 'right' | 'bottom' */
  setShift(side) {
    this.shiftX = side === 'right' ? 0.26 : side === 'hint' ? 0.14 : 0;
    this.shiftY = side === 'bottom' ? 0.22 : side === 'select' ? 0.12 : 0;
  }

  resize(w, h) {
    this.w = w; this.h = h;
    this.camera.aspect = w / h;
    // pull back on narrow screens
    const portrait = h > w;
    this.camera.position.set(portrait ? 8.5 : 6.5, portrait ? 4.4 : 3.4, portrait ? 10 : 7.5);
    this.camera.lookAt(0, 0.8, 0);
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
      this.spinVel += (0.25 - this.spinVel) * Math.min(1, dt * 1.5);
      this.turn += this.spinVel * dt;
    }
    const k = Math.min(1, dt * 6);
    this.curShiftX += (this.shiftX - this.curShiftX) * k;
    this.curShiftY += (this.shiftY - this.curShiftY) * k;
    this.applyOffset();
    if (this.car) {
      this.car.rotation.y = this.turn;
      if (this.pop > 0) { this.pop -= dt; const s = 1 + Math.max(0, this.pop) * 0.4; this.car.scale.set(s, s, s); }
      animateCar(this.car, dt, 0, Math.sin(this.t * 0.7) * 0.3, this.t);
    }
    this.table.rotation.y = this.turn;
    this.ring.material.color.setHSL((this.t * 0.05) % 1, 0.9, 0.6);
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
