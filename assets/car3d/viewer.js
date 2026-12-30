import * as THREE from './vendor/three.module.min.js';
import { OrbitControls } from './vendor/addons/controls/OrbitControls.js';
import { GLTFLoader } from './vendor/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from './vendor/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from './vendor/addons/environments/RoomEnvironment.js';

const MODEL_URL = './models/ferrari.glb';
const MESSAGE_SOURCE = 'piaobuddy-car3d';
const params = new URLSearchParams(window.location.search);
const viewId = params.get('viewId') || '';
const modelName = params.get('model') || '';

const stage = document.getElementById('stage');
const canvas = document.getElementById('canvas');
const hintEl = document.getElementById('hint');
const loadingText = document.getElementById('loading-text');
const progressBar = document.getElementById('progress-bar');
const pinEl = document.getElementById('pin');
const pinLabel = document.getElementById('pin-label');
const partCard = document.getElementById('part-card');
const partTitle = document.getElementById('part-title');
const partSpec = document.getElementById('part-spec');
const partDesc = document.getElementById('part-desc');
const partClose = document.getElementById('part-close');
const badgeText = document.getElementById('badge-text');
const viewBar = document.getElementById('view-bar');
const actionsEl = document.getElementById('actions');
const colorsEl = document.getElementById('colors');
const btnAuto = document.getElementById('btn-auto');
const btnReset = document.getElementById('btn-reset');

function postToHost(type, payload = {}) {
  const message = JSON.stringify({ source: MESSAGE_SOURCE, viewId, type, ...payload });
  try {
    // Android / iOS WebView 通过 JavaScriptChannel 注入 Car3DBridge
    if (window.Car3DBridge && typeof window.Car3DBridge.postMessage === 'function') {
      window.Car3DBridge.postMessage(message);
      return;
    }
  } catch (_) {
    // 忽略桥接异常，继续尝试 iframe 通道
  }
  if (window.parent === window) return;
  try {
    window.parent.postMessage(message, '*');
  } catch (_) {
    // 父页面不可达时忽略，独立打开页面仍可正常使用
  }
}

/* ------------------------------ 数据定义 ------------------------------ */

const PAINTS = [
  { id: 'red', name: '熔岩红', hex: '#c1121a' },
  { id: 'green', name: '极光绿', hex: '#5f9a3c' },
  { id: 'blue', name: '电光蓝', hex: '#1f63d6' },
  { id: 'white', name: '珍珠白', hex: '#eef0ec' },
  { id: 'silver', name: '钛银灰', hex: '#9aa3a9' },
  { id: 'black', name: '曜石黑', hex: '#181c1f' },
];

const PARTS = {
  body: {
    name: '车身',
    spec: '碳纤维覆盖件 · 0.21 Cd 风阻',
    desc: '低风阻流线车身，点击底部色板即可实时切换车漆颜色。',
  },
  glass: {
    name: '车窗玻璃',
    spec: '双层隔音夹胶玻璃',
    desc: '紫外线阻隔率 99%，点击下方「车窗」按钮可升降侧窗玻璃。',
  },
  wheels: {
    name: '轮毂与制动',
    spec: '20 英寸锻造轮毂',
    desc: '轻量化锻造轮毂搭配高性能制动卡钳，有效降低簧下质量。',
  },
  lights: {
    name: '灯光系统',
    spec: '矩阵式 LED 大灯',
    desc: '自适应远近光与贯穿式尾灯，点击「大灯」按钮可开关车灯。',
  },
  interior: {
    name: '座舱内饰',
    spec: 'Nappa 真皮 · 碳纤维饰板',
    desc: '环抱式座舱设计，点击「座舱灯」按钮可开启车内氛围照明。',
  },
  doors: {
    name: '车门',
    spec: '轻量化铝合金车门',
    desc: '轻量化铝合金车门，点击下方「左门 / 右门」按钮即可开合。',
  },
  trim: {
    name: '外部套件',
    spec: '主动进气格栅 · 空气动力学套件',
    desc: '包含进气格栅、后视镜与镀铬、碳纤维装饰等外部细节。',
  },
};

/* ------------------------------ 场景初始化 ------------------------------ */

let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let loaded = false;
let visible = true;
let running = false;
let rafId = 0;
let clock = null;
let fit = null;
let bodyMesh = null;
let keyLight = null;
let shadowMesh = null;

let paintMaterial = null;
let targetPaintColor = new THREE.Color(PAINTS[0].hex);
let activePaintId = PAINTS[0].id;

let pickables = [];
let partMeshes = new Map();
let selectedPart = null;
let pinWorld = new THREE.Vector3();
let pinPivot = null;
const pinLocal = new THREE.Vector3();
let outlineMaterial = null;
let outlineMeshes = [];
const doorPivots = { L: null, R: null };
const doorState = { L: { angle: 0, target: 0 }, R: { angle: 0, target: 0 } };
const DOOR_OPEN_ANGLE = THREE.MathUtils.degToRad(62);
let viewPreset = 'front';
const windowsState = { target: 1, value: 1 }; // 1 升起关闭，0 降下打开
let windowMaterial = null;
const windowPanes = [];
let windowPreviousVisible = true;
const headlightToggles = [];
let cabinLight = null;
const lightState = { head: 0, headTarget: 0, cabin: 0, cabinTarget: 0 };

const OUTLINE_HEX = 0x9be24a;

let autoRotateEnabled = true;
let dragging = false;
let idleTimer = 0;
let viewTween = null;
let cardShift = 0;

const DEFAULT_DIR = new THREE.Vector3(0.74, 0.36, -1.0).normalize();
const defaultTarget = new THREE.Vector3();
const defaultPosition = new THREE.Vector3();
let defaultDistance = 8;

const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function initScene() {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  scene = new THREE.Scene();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTexture;
  scene.environmentIntensity = 0.85;
  pmrem.dispose();

  camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200);

  keyLight = new THREE.DirectionalLight(0xffffff, 2.3);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.bias = -0.0006;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);
  scene.add(keyLight.target);

  const fillLight = new THREE.DirectionalLight(0xe8f2ff, 0.9);
  fillLight.position.set(-6, 4, 5);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xfff1dd, 1.1);
  rimLight.position.set(-3, 2.5, -7);
  scene.add(rimLight);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xdfe8d7, 0.35));

  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.rotateSpeed = 0.85;
  controls.zoomSpeed = 0.9;
  controls.panSpeed = 0.7;
  controls.screenSpacePanning = true;
  controls.minPolarAngle = 0.03;
  controls.maxPolarAngle = Math.PI / 2 - 0.02;
  controls.autoRotateSpeed = 0.75;
  controls.enabled = false;

  autoRotateEnabled = !reducedMotion;
  controls.autoRotate = autoRotateEnabled;
  syncAutoButton();

  controls.addEventListener('start', () => {
    dragging = true;
    controls.autoRotate = false;
    window.clearTimeout(idleTimer);
    if (viewTween) {
      viewTween = null;
    }
  });
  controls.addEventListener('end', () => {
    dragging = false;
    scheduleAutoResume();
  });

  clock = new THREE.Clock();
}

function handleResize() {
  if (!renderer || !camera) return;
  const width = Math.max(1, Math.floor(stage.clientWidth));
  const height = Math.max(1, Math.floor(stage.clientHeight));
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();

  if (!fit) return;

  if (viewTween) {
    viewTween = null;
    controls.enabled = true;
  }

  if (viewPreset === 'interior') {
    applyViewLimits(true);
    controls.update();
    return;
  }

  // 旋转/缩放窗口后按新的宽高比重新计算合适距离，避免车辆被裁切
  const dir = camera.position.clone().sub(controls.target);
  if (dir.lengthSq() < 1e-6) dir.copy(DEFAULT_DIR);
  dir.normalize();

  const newDist = computeFitDistance(dir, controls.target);
  const minDist = newDist * 0.42;
  const maxDist = newDist * 2.4;
  controls.minDistance = Math.min(minDist, newDist * 0.85);
  controls.maxDistance = Math.max(maxDist, newDist * 1.15);

  if (!userMovedCamera) {
    defaultDistance = newDist;
    defaultPosition.copy(defaultTarget).addScaledVector(DEFAULT_DIR, defaultDistance);
    camera.position.copy(defaultPosition);
  } else {
    const currentDist = camera.position.distanceTo(controls.target);
    const clamped = THREE.MathUtils.clamp(currentDist, minDist, maxDist);
    camera.position.copy(controls.target).addScaledVector(dir, clamped);
  }
  controls.update();
}

let userMovedCamera = false;
let pointerDown = null;

/* ------------------------------ 相机与取景 ------------------------------ */

const _probe = new THREE.Vector3();

function computeFitDistance(dir, target) {
  const { corners, radius } = fit;
  const limits = { x: 1.02, top: 0.92, bottom: 0.66 };
  let lo = radius * 0.3;
  let hi = radius * 40;

  const fits = (dist) => {
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    for (const corner of corners) {
      _probe.copy(corner).project(camera);
      if (
        Math.abs(_probe.x) > limits.x ||
        _probe.y > limits.top ||
        _probe.y < -limits.bottom ||
        _probe.z > 1 ||
        _probe.z < -1
      ) {
        return false;
      }
    }
    return true;
  };

  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

const _tweenPos = new THREE.Vector3();
const _tweenTarget = new THREE.Vector3();

const VIEW_DIRS = {
  side: new THREE.Vector3(1, 0.2, -0.04).normalize(),
  rear: new THREE.Vector3(0.72, 0.34, 1.0).normalize(),
  top: new THREE.Vector3(0.02, 1, -0.16).normalize(),
};

function exteriorFraming(id) {
  if (id === 'front' || !VIEW_DIRS[id]) {
    return { position: defaultPosition.clone(), target: defaultTarget.clone() };
  }
  const dir = VIEW_DIRS[id];
  const target = fit.center.clone();
  const dist = computeFitDistance(dir, target);
  return { position: target.clone().addScaledVector(dir, dist), target };
}

function interiorFraming() {
  return {
    position: fit.center.clone().add(new THREE.Vector3(0.3, 1.5, 1.65)),
    target: fit.center.clone().add(new THREE.Vector3(-0.08, 0.2, -0.32)),
  };
}

function applyViewLimits(interior) {
  if (!fit) return;
  if (interior) {
    controls.minDistance = fit.radius * 0.2;
    controls.maxDistance = fit.radius * 1.2;
  } else {
    controls.minDistance = defaultDistance * 0.42;
    controls.maxDistance = defaultDistance * 2.4;
  }
}

function finalizePreset(id) {
  if (id === 'interior') {
    controls.autoRotate = false;
  } else if (autoRotateEnabled && !dragging) {
    controls.autoRotate = true;
  }
}

function syncViewChips() {
  if (stage) stage.dataset.view = viewPreset || '';
  if (!viewBar) return;
  for (const btn of viewBar.querySelectorAll('[data-view]')) {
    const active = btn.dataset.view === viewPreset;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
}

function setViewPreset(id) {
  if (!fit) return;
  const interior = id === 'interior';
  camera.fov = interior ? 55 : 30;
  camera.updateProjectionMatrix();
  const preset = interior ? interiorFraming() : exteriorFraming(id);
  viewPreset = id;
  syncViewChips();
  applyViewLimits(id === 'interior');
  startViewTween(preset.position, preset.target, id);
}

function resetView(animated = true) {
  if (!fit) return;
  camera.fov = 30;
  camera.updateProjectionMatrix();
  viewPreset = 'front';
  syncViewChips();
  applyViewLimits(false);
  if (!animated) {
    controls.target.copy(defaultTarget);
    camera.position.copy(defaultPosition);
    controls.update();
    userMovedCamera = false;
    return;
  }
  startViewTween(defaultPosition, defaultTarget, 'front');
}

function startViewTween(toPos, toTarget, presetId) {
  viewTween = {
    t: 0,
    duration: reducedMotion ? 0.01 : 0.62,
    fromPos: camera.position.clone(),
    fromTarget: controls.target.clone(),
    toPos: toPos.clone(),
    toTarget: toTarget.clone(),
    presetId,
  };
  controls.autoRotate = false;
  controls.enabled = false;
  userMovedCamera = true;
}

function updateTween(dt) {
  if (!viewTween) return;
  viewTween.t = Math.min(1, viewTween.t + dt / viewTween.duration);
  const k = 1 - Math.pow(1 - viewTween.t, 3);
  _tweenPos.lerpVectors(viewTween.fromPos, viewTween.toPos, k);
  _tweenTarget.lerpVectors(viewTween.fromTarget, viewTween.toTarget, k);
  camera.position.copy(_tweenPos);
  controls.target.copy(_tweenTarget);
  camera.lookAt(controls.target);
  if (viewTween.t >= 1) {
    const presetId = viewTween.presetId;
    viewTween = null;
    controls.enabled = true;
    controls.update();
    finalizePreset(presetId);
    scheduleAutoResume();
  }
}

/* ------------------------------ 模型加载与部件 ------------------------------ */

function partOf(rawName) {
  const name = String(rawName || '').toLowerCase();
  if (name === 'body') return 'body';
  if (name === 'glass') return 'glass';
  if (
    name.startsWith('steering') ||
    name.startsWith('interior') ||
    name === 'leather' ||
    name === 'carpet' ||
    name === 'carbon_fibre_trim' ||
    name === 'blue'
  ) {
    return 'interior';
  }
  if (name === 'lights' || name === 'lights_red' || name === 'leds') return 'lights';
  if (
    name === 'wheel' ||
    name.startsWith('rim') ||
    name.startsWith('tire') ||
    name.startsWith('brake') ||
    name.startsWith('nut') ||
    name.startsWith('centre')
  ) {
    return 'wheels';
  }
  return 'trim';
}

// 车门在 GLB 中与车身同属一个网格，但由独立壳体组成：
// 通过连通分量 + 包围盒识别左右车门（含后视镜、门把手、门饰板与门内饰等附属件）。
const _doorVec = new THREE.Vector3();
const DOOR_HINGE_OFFSET_X = 0.03;
const DOOR_HINGE_OFFSET_Z = 0.02;

function classifyDoorComponent(min, max) {
  // 世界坐标约定：-Z 车头、+Y 向上，x 符号区分左右
  if (min[2] < -0.75 || max[2] > 0.58) return null;
  if (max[2] <= -0.45) return null; // 前风挡 / 仪表台等固定件
  if (min[1] < 0.15 || max[1] > 1.15) return null;
  if (min[0] <= -0.68 && max[0] <= 0.2) return 'L';
  if (max[0] >= 0.68 && min[0] >= -0.2) return 'R';
  return null;
}

function analyzeDoorComponents(mesh, shells) {
  const geo = mesh.geometry;
  const posAttr = geo && geo.attributes.position;
  if (!posAttr) return null;
  const geoIndex = geo.index;
  const vCount = posAttr.count;
  const triCount = geoIndex ? Math.floor(geoIndex.count / 3) : Math.floor(vCount / 3);
  if (triCount <= 0) return null;

  const matrix = mesh.matrixWorld;
  const map = new Map();
  const weld = new Int32Array(vCount);
  const wpos = new Float32Array(vCount * 3);
  let uid = 0;
  for (let i = 0; i < vCount; i++) {
    _doorVec.fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
    const x = _doorVec.x;
    const y = _doorVec.y;
    const z = _doorVec.z;
    wpos[i * 3] = x;
    wpos[i * 3 + 1] = y;
    wpos[i * 3 + 2] = z;
    const key = `${Math.round(x * 2000)}_${Math.round(y * 2000)}_${Math.round(z * 2000)}`;
    let id = map.get(key);
    if (id === undefined) {
      id = uid++;
      map.set(key, id);
    }
    weld[i] = id;
  }

  const parent = new Int32Array(uid);
  for (let i = 0; i < uid; i++) parent[i] = i;
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const union = (a, b) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent[a] = b;
  };
  const triVertex = (t, k) => (geoIndex ? geoIndex.getX(t * 3 + k) : t * 3 + k);

  for (let t = 0; t < triCount; t++) {
    union(weld[triVertex(t, 0)], weld[triVertex(t, 1)]);
    union(weld[triVertex(t, 1)], weld[triVertex(t, 2)]);
  }

  const comps = new Map();
  for (let t = 0; t < triCount; t++) {
    const root = find(weld[triVertex(t, 0)]);
    let comp = comps.get(root);
    if (!comp) {
      comp = { tris: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
      comps.set(root, comp);
    }
    comp.tris.push(t);
    for (let k = 0; k < 3; k++) {
      const v = triVertex(t, k);
      for (let a = 0; a < 3; a++) {
        const value = wpos[v * 3 + a];
        if (value < comp.min[a]) comp.min[a] = value;
        if (value > comp.max[a]) comp.max[a] = value;
      }
    }
  }

  const buckets = { rest: [], L: [], R: [] };
  for (const comp of comps.values()) {
    const side = classifyDoorComponent(comp.min, comp.max);
    const target = side ? buckets[side] : buckets.rest;
    for (const t of comp.tris) target.push(t);
    if (side && mesh.name === 'body') {
      const zExtent = comp.max[2] - comp.min[2];
      if (!shells[side] || zExtent > shells[side].zExtent) {
        shells[side] = { zExtent, min: comp.min, max: comp.max };
      }
    }
  }
  if (buckets.L.length === 0 && buckets.R.length === 0) return null;
  return buckets;
}

function buildRestGeometry(mesh, tris) {
  const geo = mesh.geometry;
  const geoIndex = geo.index;
  const indices = new Uint32Array(tris.length * 3);
  let p = 0;
  for (const t of tris) {
    if (geoIndex) {
      indices[p++] = geoIndex.getX(t * 3);
      indices[p++] = geoIndex.getX(t * 3 + 1);
      indices[p++] = geoIndex.getX(t * 3 + 2);
    } else {
      indices[p++] = t * 3;
      indices[p++] = t * 3 + 1;
      indices[p++] = t * 3 + 2;
    }
  }
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(geo.attributes)) {
    out.setAttribute(name, geo.attributes[name]);
  }
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  return out;
}

function buildDoorGeometry(mesh, tris, hinge) {
  const geo = mesh.geometry;
  const posAttr = geo.attributes.position;
  const normalAttr = geo.attributes.normal;
  const uvAttr = geo.attributes.uv;
  const geoIndex = geo.index;
  const world = mesh.matrixWorld;
  const normalMat = new THREE.Matrix3().getNormalMatrix(world);
  const count = tris.length * 3;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  let p = 0;
  let u = 0;
  for (const t of tris) {
    for (let k = 0; k < 3; k++) {
      const i = geoIndex ? geoIndex.getX(t * 3 + k) : t * 3 + k;
      _doorVec.fromBufferAttribute(posAttr, i).applyMatrix4(world);
      positions[p] = _doorVec.x - hinge.x;
      positions[p + 1] = _doorVec.y - hinge.y;
      positions[p + 2] = _doorVec.z - hinge.z;
      if (normalAttr) {
        _doorVec.fromBufferAttribute(normalAttr, i).applyMatrix3(normalMat).normalize();
        normals[p] = _doorVec.x;
        normals[p + 1] = _doorVec.y;
        normals[p + 2] = _doorVec.z;
      } else {
        normals[p] = 0;
        normals[p + 1] = 1;
        normals[p + 2] = 0;
      }
      if (uvAttr) {
        uvs[u++] = uvAttr.getX(i);
        uvs[u++] = uvAttr.getY(i);
      }
      p += 3;
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (uvAttr) out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return out;
}

function splitDoors(meshes) {
  const shells = { L: null, R: null };
  const plans = [];
  for (const mesh of meshes) {
    const buckets = analyzeDoorComponents(mesh, shells);
    if (buckets) plans.push({ mesh, buckets });
  }
  if (plans.length === 0 || !shells.L || !shells.R) return false;

  // 铰链位于车门外板前缘（前车门为转轴式开门）
  const hingeL = new THREE.Vector3(shells.L.min[0] + DOOR_HINGE_OFFSET_X, 0, shells.L.min[2] + DOOR_HINGE_OFFSET_Z);
  const hingeR = new THREE.Vector3(shells.R.max[0] - DOOR_HINGE_OFFSET_X, 0, shells.R.min[2] + DOOR_HINGE_OFFSET_Z);
  const hinges = { L: hingeL, R: hingeR };
  doorPivots.L = new THREE.Group();
  doorPivots.R = new THREE.Group();
  doorPivots.L.position.copy(hingeL);
  doorPivots.R.position.copy(hingeR);
  scene.add(doorPivots.L, doorPivots.R);

  for (const plan of plans) {
    const { mesh, buckets } = plan;
    const doorGeos = {};
    if (buckets.L.length > 0) doorGeos.L = buildDoorGeometry(mesh, buckets.L, hingeL);
    if (buckets.R.length > 0) doorGeos.R = buildDoorGeometry(mesh, buckets.R, hingeR);

    if (buckets.rest.length > 0) {
      mesh.geometry = buildRestGeometry(mesh, buckets.rest);
    } else {
      mesh.visible = false;
    }

    for (const side of ['L', 'R']) {
      if (!doorGeos[side]) continue;
      const doorMesh = new THREE.Mesh(doorGeos[side], mesh.material);
      doorMesh.castShadow = true;
      doorMesh.receiveShadow = true;
      doorMesh.name = `${mesh.name || 'part'}_door_${side}`;
      doorMesh.userData.part = 'doors';
      doorMesh.userData.doorSide = side;
      doorMesh.userData.pivotSide = side;
      doorPivots[side].add(doorMesh);
      meshes.push(doorMesh);
    }
  }
  return true;
}

function createSideWindows(meshes) {
  if (!doorPivots.L || !doorPivots.R) return;
  windowMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x1f2d31,
    metalness: 0.08,
    roughness: 0.08,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
    envMapIntensity: 0.55,
  });
  // 敞篷车无侧窗框，按车门腰线与 A 柱走向拟合无框侧窗（世界坐标，挂到车门枢轴）
  const rightProfile = [
    [0.90, 0.935, -0.58],
    [0.805, 1.10, -0.26],
    [0.79, 1.05, 0.1],
    [0.795, 0.99, 0.4],
    [0.85, 0.945, 0.5],
  ];
  for (const side of ['L', 'R']) {
    const pivot = doorPivots[side];
    const sign = side === 'R' ? 1 : -1;
    const points = rightProfile.map((p) => new THREE.Vector3(p[0] * sign, p[1], p[2]));
    const center = new THREE.Vector3();
    for (const p of points) center.add(p);
    center.multiplyScalar(1 / points.length);
    const verts = [...points, center];
    const positions = new Float32Array(verts.length * 3);
    verts.forEach((p, i) => {
      positions[i * 3] = p.x - pivot.position.x;
      positions[i * 3 + 1] = p.y - pivot.position.y;
      positions[i * 3 + 2] = p.z - pivot.position.z;
    });
    const indices = [];
    for (let i = 0; i < points.length; i++) {
      indices.push(points.length, i, (i + 1) % points.length);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, windowMaterial);
    mesh.name = `side_window_${side}`;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData.part = 'glass';
    mesh.userData.doorSide = side;
    mesh.userData.pivotSide = side;
    pivot.add(mesh);
    windowPanes.push({ mesh, side });
    meshes.push(mesh);
  }
}

function setupLightMaterials(model) {
  const register = (material, hex, intensity, list) => {
    if (!material || !material.emissive) return;
    material.emissive.setHex(hex);
    material.emissiveIntensity = 0;
    list.push({ material, maxIntensity: intensity });
  };
  const head = model.getObjectByName('lights');
  const tail = model.getObjectByName('lights_red');
  register(head && head.material, 0xfff4dc, 2.0, headlightToggles);
  register(tail && tail.material, 0xff2a1a, 1.5, headlightToggles);
}

function setupModel(gltf) {
  const model = gltf.scene;
  scene.add(model);
  model.updateMatrixWorld(true);

  pickables = [];
  partMeshes = new Map();
  const handleable = [];

  model.traverse((obj) => {
    if (!obj.isMesh) return;
    if (obj.material) obj.material = obj.material.clone();
    obj.castShadow = true;
    obj.receiveShadow = true;
    handleable.push(obj);
  });

  // 车漆材质：单独的高光清漆层，便于实时换色（在拆门之前设置，门板复用同一材质）
  bodyMesh = model.getObjectByName('body');
  paintMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(PAINTS[0].hex),
    metalness: 0.5,
    roughness: 0.3,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.0,
  });
  targetPaintColor.set(PAINTS[0].hex);
  activePaintId = PAINTS[0].id;
  if (bodyMesh && bodyMesh.isMesh) {
    bodyMesh.material = paintMaterial;
  }

  // 车窗玻璃：半透明座舱玻璃
  const glassMesh = model.getObjectByName('glass');
  if (glassMesh && glassMesh.isMesh && glassMesh.material) {
    const glassMat = glassMesh.material;
    glassMat.transparent = true;
    glassMat.opacity = 0.28;
    glassMat.depthWrite = false;
    glassMat.metalness = 0.35;
    glassMat.roughness = 0.05;
    glassMat.color.set('#7f8f95');
    glassMat.envMapIntensity = 1.3;
  }

  // 拆分左右车门并挂到铰链枢轴
  splitDoors(handleable);

  // 侧窗玻璃（挂在车门枢轴下）与灯光材质
  createSideWindows(handleable);
  setupLightMaterials(model);

  // 部件归类：车门与侧窗已在上面标记
  for (const mesh of handleable) {
    if (!mesh.visible) continue;
    if (!mesh.userData.part) mesh.userData.part = partOf(mesh.name);
    pickables.push(mesh);
    if (!partMeshes.has(mesh.userData.part)) partMeshes.set(mesh.userData.part, []);
    partMeshes.get(mesh.userData.part).push(mesh);
  }

  // 包围盒与取景参数（模型朝向：-Z 为车头，+Y 向上）
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const corners = [];
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        corners.push(new THREE.Vector3(x, y, z));
      }
    }
  }
  fit = { box, size, center, corners, radius: size.length() / 2 };

  // 灯光与接触阴影随模型尺寸布置
  const r = fit.radius;
  keyLight.position.set(center.x + r * 2.0, center.y + r * 4.2, center.z - r * 2.4);
  keyLight.target.position.copy(center);
  keyLight.target.updateMatrixWorld();
  const shadowCam = keyLight.shadow.camera;
  shadowCam.left = -r * 1.9;
  shadowCam.right = r * 1.9;
  shadowCam.top = r * 1.9;
  shadowCam.bottom = -r * 1.9;
  shadowCam.near = 0.1;
  shadowCam.far = r * 12;
  shadowCam.updateProjectionMatrix();

  shadowMesh = new THREE.Mesh(
    new THREE.CircleGeometry(r * 3, 48),
    new THREE.ShadowMaterial({ color: 0x18211d, opacity: 0.28 }),
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.set(center.x, box.min.y + 0.002, center.z);
  shadowMesh.receiveShadow = true;
  scene.add(shadowMesh);

  // 座舱氛围灯：用座舱内的点光源照亮内饰（避免直接改材质影响车外前格栅等同材质部件）
  cabinLight = new THREE.PointLight(0xffd9a0, 0, 3.4, 2);
  cabinLight.position.copy(center).add(new THREE.Vector3(0, 0.42, 0.08));
  scene.add(cabinLight);

  // 部件选中描边材质：反面外扩壳体，不影响车漆本身的颜色
  outlineMaterial = new THREE.ShaderMaterial({
    uniforms: {
      thickness: { value: r * 0.006 },
      color: { value: new THREE.Color(OUTLINE_HEX) },
      opacity: { value: 0.95 },
    },
    vertexShader: `
      uniform float thickness;
      void main() {
        vec3 extruded = position + normalize(normal) * thickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 color;
      uniform float opacity;
      void main() {
        gl_FragColor = vec4(color, opacity);
      }
    `,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
  });

  defaultTarget.copy(center);
  defaultDistance = computeFitDistance(DEFAULT_DIR, defaultTarget);
  defaultPosition.copy(defaultTarget).addScaledVector(DEFAULT_DIR, defaultDistance);

  controls.target.copy(defaultTarget);
  camera.position.copy(defaultPosition);
  camera.near = Math.max(0.05, r * 0.02);
  camera.far = r * 60;
  camera.updateProjectionMatrix();
  controls.minDistance = defaultDistance * 0.42;
  controls.maxDistance = defaultDistance * 2.4;
  controls.enabled = true;
  controls.update();
}

function clearOutlines() {
  for (const outline of outlineMeshes) {
    outline.removeFromParent();
  }
  outlineMeshes = [];
}

function partHighlight(part, on) {
  if (!on) {
    clearOutlines();
    return;
  }
  const meshes = partMeshes.get(part);
  if (!meshes || !outlineMaterial) return;
  clearOutlines();
  for (const mesh of meshes) {
    if (!mesh.geometry) continue;
    const outline = new THREE.Mesh(mesh.geometry, outlineMaterial);
    outline.renderOrder = 2;
    if (mesh.userData.pivotSide && mesh.parent) {
      // 车门 / 侧窗网格挂在铰链枢轴下，描边作为子节点跟随开合与升降
      mesh.add(outline);
    } else {
      mesh.updateWorldMatrix(true, false);
      outline.matrixAutoUpdate = false;
      outline.matrix.copy(mesh.matrixWorld);
      scene.add(outline);
    }
    outlineMeshes.push(outline);
  }
}

function setPinAnchor(part, worldPoint, doorSide) {
  if (!worldPoint) return;
  if (doorSide && doorPivots[doorSide]) {
    const pivot = doorPivots[doorSide];
    pivot.updateWorldMatrix(true, false);
    pinPivot = pivot;
    pinLocal.copy(pivot.worldToLocal(worldPoint.clone()));
  } else {
    pinPivot = null;
    pinWorld.copy(worldPoint);
  }
}

function selectPart(part, worldPoint, doorSide = null) {
  if (selectedPart === part) {
    setPinAnchor(part, worldPoint, doorSide);
    return;
  }
  if (selectedPart) partHighlight(selectedPart, false);
  selectedPart = part;
  partHighlight(part, true);
  setPinAnchor(part, worldPoint, doorSide);

  const info = PARTS[part] || PARTS.trim;
  partTitle.textContent = info.name;
  partSpec.textContent = info.spec;
  partDesc.textContent = info.desc;
  partCard.hidden = false;
  // 重新触发入场动画
  partCard.style.animation = 'none';
  void partCard.offsetWidth;
  partCard.style.animation = '';
  pinLabel.textContent = info.name;
  pinEl.hidden = false;
  stage.dataset.selected = 'true';
  hintEl.style.opacity = '0';
  postToHost('select', { part });
}

function clearSelection(notify = true) {
  if (!selectedPart) return;
  const previous = selectedPart;
  partHighlight(previous, false);
  selectedPart = null;
  pinPivot = null;
  partCard.hidden = true;
  pinEl.hidden = true;
  delete stage.dataset.selected;
  hintEl.style.opacity = '';
  if (notify) postToHost('select', { part: null });
}

function toggleAction(action) {
  if (action === 'doorL' || action === 'doorR') {
    const side = action === 'doorR' ? 'R' : 'L';
    const pivot = doorPivots[side];
    if (!pivot) return;
    const open = doorState[side].target === 0;
    doorState[side].target = open ? DOOR_OPEN_ANGLE : 0;
    if (reducedMotion) {
      doorState[side].angle = doorState[side].target;
      pivot.rotation.y = (side === 'R' ? 1 : -1) * doorState[side].angle;
    }
    postToHost('door', { side, open });
  } else if (action === 'windows') {
    const open = windowsState.target > 0.5;
    windowsState.target = open ? 0 : 1;
    if (reducedMotion) {
      windowsState.value = windowsState.target;
      applyWindows();
    }
    postToHost('windows', { open });
  } else if (action === 'lights') {
    const on = lightState.headTarget === 0;
    lightState.headTarget = on ? 1 : 0;
    if (reducedMotion) lightState.head = lightState.headTarget;
    postToHost('lights', { on });
  } else if (action === 'cabin') {
    const on = lightState.cabinTarget === 0;
    lightState.cabinTarget = on ? 1 : 0;
    if (reducedMotion) lightState.cabin = lightState.cabinTarget;
    postToHost('cabin', { on });
  }
  syncActionButtons();
}

function syncActionButtons() {
  if (!actionsEl) return;
  const states = {
    doorL: doorState.L.target > 0,
    doorR: doorState.R.target > 0,
    windows: windowsState.target < 0.5,
    lights: lightState.headTarget > 0,
    cabin: lightState.cabinTarget > 0,
  };
  for (const btn of actionsEl.querySelectorAll('[data-action]')) {
    btn.setAttribute('aria-pressed', states[btn.dataset.action] ? 'true' : 'false');
  }
}

function applyWindows() {
  if (!windowMaterial) return;
  const value = windowsState.value;
  const visible = value > 0.02;
  for (const pane of windowPanes) {
    pane.mesh.visible = visible;
    pane.mesh.position.y = -(1 - value) * 0.38;
  }
  windowMaterial.opacity = 0.22 * value;
  if (visible !== windowPreviousVisible) {
    windowPreviousVisible = visible;
    if (selectedPart === 'glass') {
      partHighlight('glass', false);
      partHighlight('glass', true);
    }
  }
}

function applyLighting() {
  for (const item of headlightToggles) {
    item.material.emissiveIntensity = lightState.head * item.maxIntensity;
  }
  if (cabinLight) {
    cabinLight.intensity = lightState.cabin * 9;
  }
}

/* ------------------------------ 交互：点选 / 换色 / 按钮 ------------------------------ */

const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2();

function handlePick(clientX, clientY) {
  if (!loaded || !camera) return;
  const rect = canvas.getBoundingClientRect();
  pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObjects(pickables, false);
  if (hits.length > 0) {
    const hit = hits[0];
    const part = hit.object.userData.part || 'trim';
    const doorSide = hit.object.userData.doorSide || null;
    selectPart(part, hit.point, doorSide);
    postToHost('hit', {
      part,
      point: [
        Number(hit.point.x.toFixed(3)),
        Number(hit.point.y.toFixed(3)),
        Number(hit.point.z.toFixed(3)),
      ],
    });
  } else {
    clearSelection();
  }
}

function bindCanvasPointer() {
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    userMovedCamera = true;
    pointerDown = { x: event.clientX, y: event.clientY, time: performance.now(), id: event.pointerId };
  });
  canvas.addEventListener('pointerup', (event) => {
    if (!pointerDown || event.pointerId !== pointerDown.id) return;
    const dx = event.clientX - pointerDown.x;
    const dy = event.clientY - pointerDown.y;
    const elapsed = performance.now() - pointerDown.time;
    const isTap = dx * dx + dy * dy < 36 && elapsed < 500;
    pointerDown = null;
    if (isTap) handlePick(event.clientX, event.clientY);
  });
  canvas.addEventListener('pointercancel', () => {
    pointerDown = null;
  });
  canvas.addEventListener('wheel', () => {
    userMovedCamera = true;
  }, { passive: true });
}

function buildColorSwatches() {
  colorsEl.innerHTML = '';
  for (const paint of PAINTS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch';
    btn.dataset.paint = paint.id;
    btn.style.backgroundColor = paint.hex;
    btn.title = paint.name;
    btn.setAttribute('aria-label', `车漆颜色：${paint.name}`);
    btn.setAttribute('aria-pressed', paint.id === activePaintId ? 'true' : 'false');
    btn.addEventListener('click', () => setPaint(paint));
    colorsEl.appendChild(btn);
  }
}

function setPaint(paint) {
  activePaintId = paint.id;
  targetPaintColor.set(paint.hex);
  for (const btn of colorsEl.querySelectorAll('.swatch')) {
    btn.setAttribute('aria-pressed', btn.dataset.paint === paint.id ? 'true' : 'false');
  }
  postToHost('color', { id: paint.id, name: paint.name, hex: paint.hex });
}

function syncAutoButton() {
  btnAuto.classList.toggle('is-active', autoRotateEnabled);
  btnAuto.setAttribute('aria-pressed', autoRotateEnabled ? 'true' : 'false');
}

function scheduleAutoResume() {
  window.clearTimeout(idleTimer);
  if (!autoRotateEnabled) return;
  idleTimer = window.setTimeout(() => {
    if (!dragging && !viewTween && loaded && viewPreset !== 'interior') controls.autoRotate = true;
  }, 3200);
}

function bindUi() {
  if (reducedMotion) {
    autoRotateEnabled = false;
  }
  buildColorSwatches();

  if (badgeText && modelName) {
    badgeText.textContent = `${modelName} · 3D 实时预览`;
  }
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
    hintEl.textContent = '单指旋转 · 双指缩放/平移 · 点击部件';
  } else {
    hintEl.textContent = '拖动旋转 · 滚轮缩放 · 点击部件';
  }

  if (viewBar) {
    viewBar.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => setViewPreset(btn.dataset.view));
    });
  }
  if (actionsEl) {
    actionsEl.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => toggleAction(btn.dataset.action));
    });
  }
  syncViewChips();
  syncActionButtons();

  btnAuto.addEventListener('click', () => {
    autoRotateEnabled = !autoRotateEnabled;
    controls.autoRotate = autoRotateEnabled && !dragging && !viewTween && viewPreset !== 'interior';
    syncAutoButton();
    if (!autoRotateEnabled) window.clearTimeout(idleTimer);
    else scheduleAutoResume();
  });

  btnReset.addEventListener('click', () => {
    resetView(true);
  });

  partClose.addEventListener('click', () => clearSelection());

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') clearSelection();
  });

  bindCanvasPointer();
}

/* ------------------------------ 渲染循环 ------------------------------ */

function updatePin() {
  if (!pinEl || pinEl.hidden || !selectedPart || !camera) return;
  if (pinPivot) {
    pinPivot.updateWorldMatrix(true, false);
    pinWorld.copy(pinLocal).applyMatrix4(pinPivot.matrixWorld);
  }
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  const projected = _probe.copy(pinWorld).project(camera);
  if (projected.z > 1 || projected.z < -1) {
    pinEl.style.opacity = '0';
    return;
  }
  pinEl.style.opacity = '1';
  const x = (projected.x * 0.5 + 0.5) * width;
  const y = (-projected.y * 0.5 + 0.5) * height;
  pinEl.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -135%)`;
}

function tick() {
  if (!running) return;
  rafId = requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  updateTween(dt);
  const tweening = !!viewTween;
  for (const side of ['L', 'R']) {
    const state = doorState[side];
    const pivot = doorPivots[side];
    if (!pivot || state.angle === state.target) continue;
    if (reducedMotion) {
      state.angle = state.target;
    } else {
      state.angle += (state.target - state.angle) * (1 - Math.exp(-dt * 7.5));
      if (Math.abs(state.target - state.angle) < 0.002) state.angle = state.target;
    }
    pivot.rotation.y = (side === 'R' ? 1 : -1) * state.angle;
  }
  if (windowsState.value !== windowsState.target) {
    windowsState.value += (windowsState.target - windowsState.value) * (1 - Math.exp(-dt * 6.5));
    if (Math.abs(windowsState.target - windowsState.value) < 0.002) windowsState.value = windowsState.target;
    applyWindows();
  }
  if (lightState.head !== lightState.headTarget || lightState.cabin !== lightState.cabinTarget) {
    const ease = 1 - Math.exp(-dt * 9);
    lightState.head += (lightState.headTarget - lightState.head) * ease;
    lightState.cabin += (lightState.cabinTarget - lightState.cabin) * ease;
    if (Math.abs(lightState.headTarget - lightState.head) < 0.002) lightState.head = lightState.headTarget;
    if (Math.abs(lightState.cabinTarget - lightState.cabin) < 0.002) lightState.cabin = lightState.cabinTarget;
    applyLighting();
  }
  if (tweening) {
    camera.lookAt(controls.target);
  } else {
  controls.update();
  if (fit) {
    // 平移限制在车辆周围，避免把车拖出视野
    const limitX = fit.size.x * 0.42;
    const limitY = fit.size.y * 0.5;
    const limitZ = fit.size.z * 0.42;
    controls.target.x = THREE.MathUtils.clamp(controls.target.x, fit.center.x - limitX, fit.center.x + limitX);
    controls.target.y = THREE.MathUtils.clamp(
      controls.target.y,
      fit.center.y - limitY - fit.size.y * 0.3,
      fit.center.y + limitY,
    );
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, fit.center.z - limitZ, fit.center.z + limitZ);
  }
  }

  if (paintMaterial && !paintMaterial.color.equals(targetPaintColor)) {
    paintMaterial.color.lerp(targetPaintColor, 1 - Math.exp(-dt * 9));
    const dr = paintMaterial.color.r - targetPaintColor.r;
    const dg = paintMaterial.color.g - targetPaintColor.g;
    const db = paintMaterial.color.b - targetPaintColor.b;
    if (dr * dr + dg * dg + db * db < 4e-6) {
      paintMaterial.color.copy(targetPaintColor);
    }
  }

  if (selectedPart && outlineMaterial) {
    const pulse = 0.72 + 0.24 * Math.sin(t * 4.2);
    outlineMaterial.uniforms.opacity.value = pulse;
  }

  // 打开部件信息卡时把车辆轻微上移，避免卡片遮挡选中部件与开门动画
  const shiftTarget = selectedPart ? 1 : 0;
  cardShift += (shiftTarget - cardShift) * (1 - Math.exp(-dt * 10));
  if (Math.abs(cardShift - shiftTarget) < 0.001) cardShift = shiftTarget;
  if (camera) {
    if (cardShift > 0.002) {
      const sw = stage.clientWidth;
      const sh = stage.clientHeight;
      camera.setViewOffset(sw, sh, 0, cardShift * Math.min(sh * 0.14, 64), sw, sh);
    } else if (camera.view && camera.view.enabled) {
      camera.clearViewOffset();
    }
  }

  updatePin();
  renderer.render(scene, camera);
}

function updateLoopState() {
  const shouldRun = loaded && visible && !document.hidden;
  if (shouldRun && !running) {
    running = true;
    if (clock) clock.getDelta();
    rafId = requestAnimationFrame(tick);
  } else if (!shouldRun && running) {
    running = false;
    cancelAnimationFrame(rafId);
  }
}

/* ------------------------------ 启动与加载 ------------------------------ */

function showError(message) {
  stage.dataset.state = 'error';
  loadingText.textContent = '3D 预览加载失败';
  postToHost('error', { message: String(message || 'unknown error') });
}

function onProgress(event) {
  if (!event) return;
  let percent = null;
  if (event.total && event.lengthComputable !== false) {
    percent = Math.round((event.loaded / event.total) * 100);
  }
  if (percent !== null && Number.isFinite(percent)) {
    const clamped = Math.max(0, Math.min(100, percent));
    progressBar.style.width = `${clamped}%`;
    loadingText.textContent = `正在加载 3D 模型 ${clamped}%`;
  } else if (event.loaded) {
    loadingText.textContent = `正在加载 3D 模型 ${(event.loaded / 1024 / 1024).toFixed(1)} MB`;
  }
}

function boot() {
  try {
    initScene();
  } catch (error) {
    showError(error && error.message ? error.message : error);
    return;
  }

  bindUi();

  const resizeObserver = new ResizeObserver(() => handleResize());
  resizeObserver.observe(stage);
  handleResize();

  const intersectionObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        visible = entry.isIntersecting;
      }
      updateLoopState();
    },
    { threshold: 0.01 },
  );
  intersectionObserver.observe(stage);

  document.addEventListener('visibilitychange', updateLoopState);
  window.addEventListener('resize', handleResize);

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    loaded = false;
    updateLoopState();
    showError('webgl context lost');
  });

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('./vendor/draco/gltf/');
  dracoLoader.setDecoderConfig({ type: 'wasm' });

  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);
  gltfLoader.load(
    MODEL_URL,
    (gltf) => {
      try {
        setupModel(gltf);
        dracoLoader.dispose();
        loaded = true;
        stage.dataset.state = 'ready';
        handleResize();
        resetView(false);
        updateLoopState();
        postToHost('ready', { parts: Array.from(partMeshes.keys()) });
      } catch (error) {
        showError(error && error.message ? error.message : error);
      }
    },
    onProgress,
    (error) => {
      dracoLoader.dispose();
      showError(error && error.message ? error.message : error);
    },
  );
}

boot();
