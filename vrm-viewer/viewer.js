// SPDX-License-Identifier: AGPL-3.0-or-later
// v0.6.1 3D avatar viewer (runs inside a WebView): three.js + @pixiv/three-vrm.
// Bundled by vrm-viewer/build.mjs into src/avatar/vrm/viewerHtml.generated.ts.
// Commands arrive through window.__waidrin(cmd) (injectJavaScript from React Native):
//   {type:"load", url}            load a .vrm from a file:// URL (XHR)
//   {type:"chunk", i, n, data}    fallback: the .vrm in base64 chunks
//   {type:"expr", weights}        VRM expression targets, e.g. {happy: 0.8}
//   {type:"gesture", name}        nod, shake, jump, tremble, bow, lean, wave
//   {type:"talk", on}             mouth flaps while text streams
//   {type:"speech", timeline, elapsed}  visemes [[ms, "aa"|"ih"|"ou"|"ee"|"oh"|"", weight], …]
//   {type:"motion", on}           idle breathing / blinking / gaze
//   {type:"frame", full}          bust (default) or full body
// Messages to React Native: {type:"ready"|"loaded"|"error", message?}.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";

const post = (msg) => {
  try {
    window.ReactNativeWebView?.postMessage(JSON.stringify(msg));
  } catch {
    // no bridge (desktop preview)
  }
};

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, window.innerWidth / window.innerHeight, 0.1, 30);
const light = new THREE.DirectionalLight(0xffffff, Math.PI);
light.position.set(1, 1.5, 1.2).normalize();
scene.add(light, new THREE.AmbientLight(0xffffff, 0.6));
const gaze = new THREE.Object3D();
scene.add(gaze);

let full = false;
let headY = 1.4;
function frame() {
  const h = headY;
  if (full) {
    camera.position.set(0, h * 0.56, h * 2.5);
    camera.lookAt(0, h * 0.54, 0);
  } else {
    camera.position.set(0, h - 0.05, 1.35);
    camera.lookAt(0, h - 0.15, 0);
  }
}
frame();
window.addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

let vrm = null;
let motion = true;
let talking = false;
let speech = null; // {start, timeline}
const targets = {};
const current = {};
const PRESETS = ["happy", "angry", "sad", "relaxed", "surprised"];
const VISEMES = ["aa", "ih", "ou", "ee", "oh"];
let gesture = null; // {name, start, ms}
const GESTURE_MS = { nod: 900, shake: 1000, jump: 700, tremble: 600, bow: 1300, lean: 1400, wave: 1600 };
let nextBlink = performance.now() + 2500;
let nextGaze = 0;

function bone(name) {
  return vrm?.humanoid?.getNormalizedBoneNode(name) ?? null;
}

function setRot(name, x, y, z) {
  const b = bone(name);
  if (b) b.rotation.set(x, y, z);
}

function onLoaded(gltf) {
  if (vrm) {
    scene.remove(vrm.scene);
    VRMUtils.deepDispose(vrm.scene);
  }
  vrm = gltf.userData.vrm;
  if (!vrm) {
    post({ type: "error", message: "Not a VRM file" });
    return;
  }
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  if (VRMUtils.combineSkeletons) VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm);
  vrm.scene.traverse((o) => {
    o.frustumCulled = false;
  });
  scene.add(vrm.scene);
  const head = bone("head");
  if (head) {
    vrm.scene.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    head.getWorldPosition(p);
    headY = p.y || 1.4;
  }
  frame();
  if (vrm.lookAt) vrm.lookAt.target = gaze;
  post({ type: "loaded" });
}

function parseBuffer(buffer) {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  loader.parse(buffer, "", onLoaded, (e) => post({ type: "error", message: String(e?.message ?? e) }));
}

function loadUrl(url) {
  const xhr = new XMLHttpRequest();
  xhr.open("GET", url, true);
  xhr.responseType = "arraybuffer";
  xhr.onload = () => {
    if ((xhr.status === 200 || xhr.status === 0) && xhr.response && xhr.response.byteLength > 0) parseBuffer(xhr.response);
    else post({ type: "error", message: `xhr ${xhr.status}`, fallback: true });
  };
  xhr.onerror = () => post({ type: "error", message: "xhr failed", fallback: true });
  xhr.send();
}

let chunks = [];
function addChunk(cmd) {
  if (cmd.i === 0) chunks = [];
  const bin = atob(cmd.data);
  const bytes = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
  chunks[cmd.i] = bytes;
  if (chunks.filter(Boolean).length === cmd.n) {
    const size = chunks.reduce((n, c) => n + c.length, 0);
    const all = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      all.set(c, at);
      at += c.length;
    }
    chunks = [];
    parseBuffer(all.buffer);
  }
}

window.__waidrin = (cmd) => {
  try {
    if (cmd.type === "load") loadUrl(cmd.url);
    else if (cmd.type === "chunk") addChunk(cmd);
    else if (cmd.type === "expr") {
      for (const k of PRESETS) targets[k] = cmd.weights?.[k] ?? 0;
    } else if (cmd.type === "gesture") {
      if (GESTURE_MS[cmd.name]) gesture = { name: cmd.name, start: performance.now(), ms: GESTURE_MS[cmd.name] };
    } else if (cmd.type === "talk") talking = !!cmd.on;
    else if (cmd.type === "speech") speech = cmd.timeline?.length ? { start: performance.now() - (cmd.elapsed || 0), timeline: cmd.timeline } : null;
    else if (cmd.type === "motion") motion = !!cmd.on;
    else if (cmd.type === "frame") {
      full = !!cmd.full;
      frame();
    }
  } catch (e) {
    post({ type: "error", message: String(e?.message ?? e) });
  }
};

function gestureOffsets(name, p) {
  const s = Math.sin(p * Math.PI);
  const o = { head: [0, 0, 0], spine: [0, 0, 0], hipsY: 0, rArm: null, rFore: null };
  if (name === "nod") o.head[0] = Math.sin(p * Math.PI * 4) * 0.22 * (1 - p * 0.5);
  else if (name === "shake") o.head[1] = Math.sin(p * Math.PI * 4) * 0.35 * (1 - p * 0.4);
  else if (name === "jump") o.hipsY = 0.12 * s;
  else if (name === "tremble") {
    o.spine[2] = Math.sin(p * 90) * 0.03;
    o.head[2] = Math.sin(p * 70) * 0.04;
  } else if (name === "bow") o.spine[0] = 0.45 * Math.min(1, s * 1.6);
  else if (name === "lean") o.spine[2] = 0.18 * Math.min(1, s * 1.5);
  else if (name === "wave") {
    const up = Math.min(1, s * 2);
    o.rArm = [0, 0, 1.25 - up * 2.1];
    o.rFore = [0, 0, -up * (0.6 + Math.sin(p * Math.PI * 6) * 0.35)];
  }
  return o;
}

const clock = new THREE.Clock();
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.1);
  const now = performance.now();
  const t = now / 1000;
  if (vrm) {
    const em = vrm.expressionManager;
    // Expressions (smoothed).
    for (const k of PRESETS) {
      current[k] = (current[k] ?? 0) + ((targets[k] ?? 0) - (current[k] ?? 0)) * Math.min(1, dt * 6);
      em?.setValue(k, current[k]);
    }
    // Mouth: TTS visemes, else a flap while text streams.
    const mouth = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
    if (speech) {
      const ms = now - speech.start;
      const tl = speech.timeline;
      if (ms > tl[tl.length - 1][0] + 400) speech = null;
      else {
        let cur = null;
        for (const step of tl) {
          if (step[0] > ms) break;
          cur = step;
        }
        if (cur && cur[1]) mouth[cur[1]] = cur[2];
      }
    } else if (talking) mouth.aa = 0.25 + 0.25 * Math.sin(t * 18);
    for (const v of VISEMES) {
      current[v] = (current[v] ?? 0) + (mouth[v] - (current[v] ?? 0)) * Math.min(1, dt * 18);
      em?.setValue(v, current[v]);
    }
    // Blinking.
    let blink = 0;
    if (motion) {
      if (now > nextBlink + 160) nextBlink = now + 2800 + Math.random() * 3600;
      if (now >= nextBlink) blink = Math.sin(((now - nextBlink) / 160) * Math.PI);
    }
    em?.setValue("blink", Math.max(0, blink));
    // Gaze: mostly at the camera, small wanders.
    if (now > nextGaze) {
      nextGaze = now + 1800 + Math.random() * 2600;
      const off = motion && Math.random() < 0.45 ? 0.25 : 0;
      gaze.position.set(camera.position.x + (Math.random() - 0.5) * off, camera.position.y + (Math.random() - 0.5) * off * 0.5, camera.position.z);
    }
    // Pose: rest (arms down) + breathing + gesture.
    const breath = motion ? Math.sin(t * 1.65) : 0;
    let g = null;
    if (gesture) {
      const p = (now - gesture.start) / gesture.ms;
      if (p >= 1) gesture = null;
      else g = gestureOffsets(gesture.name, p);
    }
    const head = g ? g.head : [0, 0, 0];
    const spine = g ? g.spine : [0, 0, 0];
    setRot("spine", 0.015 * breath + spine[0], spine[1], spine[2]);
    setRot("chest", 0.012 * breath, 0, 0);
    setRot("neck", 0, motion ? Math.sin(t * 0.37) * 0.03 : 0, 0);
    setRot("head", head[0] + (motion ? Math.sin(t * 0.5) * 0.02 : 0), head[1], head[2] + (motion ? Math.sin(t * 0.29) * 0.02 : 0));
    setRot("leftUpperArm", 0, 0, -1.25 + 0.02 * breath);
    setRot("rightUpperArm", ...(g?.rArm ?? [0, 0, 1.25 - 0.02 * breath]));
    setRot("leftLowerArm", 0, 0, -0.15);
    setRot("rightLowerArm", ...(g?.rFore ?? [0, 0, 0.15]));
    const hips = bone("hips");
    if (hips) {
      if (hips.userData.restY === undefined) hips.userData.restY = hips.position.y;
      hips.position.y = hips.userData.restY + (g ? g.hipsY : 0);
    }
    vrm.update(dt);
  }
  renderer.render(scene, camera);
}
tick();
post({ type: "ready" });
