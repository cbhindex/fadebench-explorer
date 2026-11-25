// The comparison viewer: one OpenSeadragon viewer with two tiled images split by a curtain,
// the nuclei overlay, the side panel and the URL state.
import OpenSeadragon from 'openseadragon';
import { Overlay, loadContours } from './overlay';
import { readHash, writeHash, prefersReducedMotion, type ViewState } from './state';

type Metrics = { de?: number; pq?: number; rde?: number; rpq?: number; nuclei: number };
type Roi = {
  id: string; label: string; group: string; cohort: number; quartile: string;
  shift: { dx: number; dy: number }; metrics: Record<string, Metrics>;
};

const BASE = import.meta.env.BASE_URL;
const LEFT_ORDER = ['original', 'reinhard', 'macenko', 'vahadane', 'pix2pix', 'stainnet'];
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const idle = (fn: () => void) =>
  ('requestIdleCallback' in window ? (window as any).requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 600));

export function initViewer(): void {
  const stage = $('stage');
  if (!stage) return;
  const data = JSON.parse($('rois-data').textContent || '{}');
  const SIZE: number = data.size;
  const MPP: number = data.mpp;
  const rois: Record<string, Roi> = Object.fromEntries(data.rois.map((r: Roi) => [r.id, r]));
  const labels: Record<string, string> = Object.fromEntries(data.conditions.map((c: any) => [c.id, c.label]));
  const reduced = prefersReducedMotion;

  // ------------------------------------------------------------ OpenSeadragon
  const viewer = (OpenSeadragon as any)({
    element: $('osd'),
    drawer: 'canvas',
    showNavigationControl: false,
    cooperativeGestures: true,
    gestureSettingsMouse: { scrollToZoom: true, clickToZoom: false, dblClickToZoom: true, flickEnabled: false },
    gestureSettingsTouch: { pinchToZoom: true, clickToZoom: false, dblClickToZoom: true, flickEnabled: false },
    animationTime: 0.7,
    springStiffness: 8,
    blendTime: 0.15,
    visibilityRatio: 0.7,
    constrainDuringPan: true,
    minZoomImageRatio: 0.9,
    maxZoomPixelRatio: 3,
    zoomPerScroll: 1.25,
    immediateRender: false,
    imageLoaderLimit: 8,
    keyboardNavEnabled: false,
    preserveImageSizeOnResize: true,
  });
  (OpenSeadragon as any).setString('GestureHints.Scroll', 'Use {0} + scroll to zoom');

  let curtain = 0.5;
  let leftItem: any = null;
  const rightLayer: any[] = [];
  const stageW = () => stage.clientWidth;
  const curtainPx = () => curtain * stageW();
  const overlay = new Overlay($<HTMLCanvasElement>('overlay'), curtainPx, reduced);
  const atHome = () => viewer.viewport.getZoom(true) <= viewer.viewport.getHomeZoom() * 1.05;

  // ------------------------------------------------------------ curtain and clip
  const handle = $('handle');
  const lastClip = new WeakMap<any, string>();
  function updateClip(): void {
    const px = curtainPx();
    for (const item of rightLayer) {
      const p = item.viewerElementToImageCoordinates(new (OpenSeadragon as any).Point(px, 0));
      const x = clamp(p.x, 0, SIZE);
      const key = x.toFixed(2);
      if (lastClip.get(item) !== key) {
        lastClip.set(item, key);
        item.setClip(new (OpenSeadragon as any).Rect(x, -20, SIZE - x + 20, SIZE + 40));
      }
    }
  }
  function setCurtain(f: number): void {
    curtain = clamp(f, 0, 1);
    handle.style.left = `${curtain * 100}%`;
    handle.setAttribute('aria-valuenow', String(Math.round(curtain * 100)));
    updateClip();
    overlay.left.item = leftItem;
    overlay.request();
  }
  function animateCurtain(points: number[], ms: number): void {
    if (reduced()) return setCurtain(points[points.length - 1]);
    const t0 = performance.now();
    const seg = points.length - 1;
    const ease = (t: number) => 0.5 - Math.cos(Math.PI * t) / 2;
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      const k = Math.min(seg - 1, Math.floor(t * seg));
      const local = ease(t * seg - k);
      setCurtain(points[k] + (points[k + 1] - points[k]) * local);
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  let dragging = false;
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dragging = true;
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const r = stage.getBoundingClientRect();
    setCurtain((e.clientX - r.left) / r.width);
  });
  const endDrag = () => (dragging = false);
  handle.addEventListener('pointerup', endDrag);
  handle.addEventListener('pointercancel', endDrag);
  handle.addEventListener('dblclick', () => animateCurtain([curtain, 0.5], 300));
  handle.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    if (e.key === 'ArrowLeft') setCurtain(curtain - step);
    else if (e.key === 'ArrowRight') setCurtain(curtain + step);
    else if (e.key === 'Home') setCurtain(0);
    else if (e.key === 'End') setCurtain(1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  // With a mouse at the home zoom, pressing or dragging anywhere moves the curtain; otherwise it pans.
  viewer.addHandler('canvas-press', (e: any) => {
    if (e.pointerType === 'mouse' && atHome()) setCurtain(e.position.x / stageW());
  });
  viewer.addHandler('canvas-drag', (e: any) => {
    if (e.pointerType === 'mouse' && atHome()) {
      e.preventDefaultAction = true;
      setCurtain(e.position.x / stageW());
    }
  });

  // ------------------------------------------------------------ scale bar, zoom state
  const scaleText = $('scale-text');
  const scaleBar = $('scale-bar');
  const NICE = [5, 10, 20, 25, 50, 100, 200, 250, 500];
  function updateScale(): void {
    if (!leftItem) return;
    const P = (OpenSeadragon as any).Point;
    const s = (leftItem.imageToViewerElementCoordinates(new P(1000, 0)).x - leftItem.imageToViewerElementCoordinates(new P(0, 0)).x) / 1000;
    if (!(s > 0)) return;
    const umPerPx = MPP / s;
    let v = NICE[0];
    for (const n of NICE) if (n / umPerPx <= 120) v = n;
    scaleBar.style.width = `${(v / umPerPx).toFixed(1)}px`;
    scaleText.textContent = `${v} µm`;
  }
  function sync(): void {
    updateClip();
    updateScale();
    stage.classList.toggle('zoomed', !atHome());
    overlay.request();
  }
  viewer.addHandler('animation', sync);
  viewer.addHandler('viewport-change', sync);
  viewer.addHandler('update-viewport', () => overlay.request());
  viewer.addHandler('resize', () => {
    overlay.resize();
    sync();
  });

  $('zoom-in').addEventListener('click', () => viewer.viewport.zoomBy(1.6));
  $('zoom-out').addEventListener('click', () => viewer.viewport.zoomBy(1 / 1.6));
  $('zoom-home').addEventListener('click', () => viewer.viewport.goHome());

  // ------------------------------------------------------------ tiled images
  const dzi = (roi: string, cond: string) => `${BASE}tiles/${roi}/${cond}.dzi`;
  function addItem(roi: string, cond: string, index: number | undefined, opacity: number): Promise<any> {
    const shift = cond === 'desres' ? rois[roi].shift : { dx: 0, dy: 0 };
    return new Promise((resolve, reject) =>
      viewer.addTiledImage({
        tileSource: dzi(roi, cond),
        x: shift.dx / SIZE,
        y: shift.dy / SIZE,
        width: 1,
        index,
        opacity,
        success: (e: any) => resolve(e.item),
        error: (e: any) => reject(new Error(`cannot open ${dzi(roi, cond)}: ${e?.message || ''}`)),
      }),
    );
  }
  function whenLoaded(item: any, ms = 3000): Promise<void> {
    return new Promise((resolve) => {
      if (item.getFullyLoaded?.()) return resolve();
      const done = () => {
        clearTimeout(timer);
        item.removeHandler('fully-loaded-change', onChange);
        resolve();
      };
      const onChange = (e: any) => e.fullyLoaded && done();
      const timer = setTimeout(done, ms);
      item.addHandler('fully-loaded-change', onChange);
    });
  }
  function fade(item: any, from: number, to: number, ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (reduced()) {
        item.setOpacity(to);
        return resolve();
      }
      const t0 = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - t0) / ms);
        item.setOpacity(from + (to - from) * t);
        if (t < 1) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
  }
  function fadeElement(el: HTMLElement, to: number, ms: number): Promise<void> {
    el.style.transition = reduced() ? 'none' : `opacity ${ms}ms ease`;
    el.style.opacity = String(to);
    return new Promise((r) => setTimeout(r, reduced() ? 0 : ms));
  }
  const loading = $('loading');
  const busy = (on: boolean) => loading.classList.toggle('on', on);

  async function loadRoi(s: ViewState, first: boolean): Promise<void> {
    const osdEl = $('osd');
    if (!first) await fadeElement(osdEl, 0, 150);
    viewer.world.removeAll();
    rightLayer.length = 0;
    leftItem = null;
    const [l, r] = await Promise.all([addItem(s.roi, s.left, 0, 1), addItem(s.roi, s.right, undefined, 1)]);
    leftItem = l;
    rightLayer.push(r);
    viewer.viewport.goHome(true);
    sync();
    await Promise.all([whenLoaded(l), whenLoaded(r)]);
    await fadeElement(osdEl, 1, first ? 0 : 250);
  }
  // A swap waits at most SWAP_WAIT ms for the new image; tiles still missing then sharpen in place.
  const SWAP_WAIT = 900;
  async function swapLeft(s: ViewState): Promise<void> {
    const old = leftItem;
    const item = await addItem(s.roi, s.left, 0, 1);
    await whenLoaded(item, SWAP_WAIT);
    leftItem = item;
    overlay.left.item = item;
    if (old) {
      await fade(old, 1, 0, 250);
      viewer.world.removeItem(old);
    }
    sync();
  }
  async function swapRight(s: ViewState): Promise<void> {
    const old = rightLayer.slice();
    const item = await addItem(s.roi, s.right, undefined, 0);
    rightLayer.push(item);
    updateClip();
    await whenLoaded(item, SWAP_WAIT);
    await fade(item, 0, 1, 250);
    for (const o of old) {
      viewer.world.removeItem(o);
      rightLayer.splice(rightLayer.indexOf(o), 1);
    }
    sync();
  }

  // ------------------------------------------------------------ nuclei overlay
  async function setOverlay(s: ViewState, scan: boolean): Promise<void> {
    if (!s.nuclei) {
      if (overlay.enabled) await overlay.hide();
      return;
    }
    const [lc, rc] = await Promise.all([loadContours(BASE, s.roi, s.left), loadContours(BASE, s.roi, s.right)]);
    overlay.left = { item: leftItem, contours: lc };
    overlay.right = { item: rightLayer[rightLayer.length - 1] || null, contours: rc };
    if (!overlay.enabled) {
      await overlay.show(scan);
      if (atHome()) toast('Zoom in to see individual nuclei');
    } else overlay.request();
  }

  // ------------------------------------------------------------ panel
  const fmt = (v: number | undefined, d: number) => (v === undefined || v === null ? '—' : v.toFixed(d));
  function setText(id: string, text: string): void {
    const el = $(id);
    if (el.textContent === text) return;
    el.textContent = text;
    if (!reduced()) {
      el.animate([{ opacity: 0.2, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'ease-out' });
    }
  }
  function updatePanel(s: ViewState): void {
    const r = rois[s.roi];
    const q = r.quartile === 'Q1' ? ' (smallest colour difference)' : r.quartile === 'Q4' ? ' (largest colour difference)' : '';
    $('roi-line').textContent = `${r.label} · cohort ${r.cohort} · ${r.quartile}${q}`;
    document.querySelectorAll<HTMLElement>('[data-roi]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.roi === s.roi)));
    document.querySelectorAll<HTMLElement>('[data-left]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.left === s.left)));
    document.querySelectorAll<HTMLElement>('[data-right]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.right === s.right)));
    $<HTMLInputElement>('nuclei').checked = s.nuclei;
    $('nuclei-note').hidden = !s.nuclei;
    const rightName = s.right === 'desres' ? 'Reference' : 'Original';
    $('label-left').textContent = labels[s.left];
    $('label-right').textContent = s.right === 'desres' ? 'Reference (destained-restained)' : 'Original';
    $('th-left').textContent = labels[s.left];
    $('th-right').textContent = rightName;
    const L = r.metrics[s.left];
    const R = r.metrics[s.right];
    setText('de-left', fmt(L.de, 2));
    setText('de-right', fmt(R.de, 2));
    setText('pq-left', fmt(L.pq, 3));
    setText('pq-right', fmt(R.pq, 3));
    $('row-nuclei').hidden = !s.nuclei;
    setText('n-left', L.nuclei.toLocaleString('en-GB'));
    setText('n-right', R.nuclei.toLocaleString('en-GB'));
    const cmp = $('compare');
    if (s.left !== 'original' && L.rde !== undefined && L.rpq !== undefined) {
      const colour = `${Math.abs(L.rde).toFixed(2)} ${L.rde < 0 ? 'farther' : 'closer'}`;
      const pq = `${Math.abs(L.rpq).toFixed(3)} ${L.rpq < 0 ? 'lower' : 'higher'}`;
      cmp.innerHTML = `vs Original: colour <b>${colour}</b> · PQ <b>${pq}</b>`;
      cmp.hidden = false;
    } else cmp.hidden = true;
  }

  let toastTimer = 0;
  function toast(msg: string): void {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => t.classList.remove('on'), 2200);
  }

  // ------------------------------------------------------------ prefetch
  // Level that fills the stage at the home zoom; on high-density screens one level lower is
  // prefetched (a quarter of the bytes), and the full level sharpens after the switch.
  function prefetchLevel(): number {
    const dpr = window.devicePixelRatio || 1;
    const px = stage.clientHeight * dpr;
    const full = Math.ceil(Math.log2(Math.max(px, 1)));
    return clamp(full - (dpr > 1.5 ? 1 : 0), 8, Math.ceil(Math.log2(SIZE)));
  }
  const prefetched = new Set<string>();
  function prefetch(roi: string, conds: string[]): void {
    const L = prefetchLevel();
    const size = Math.ceil(SIZE / 2 ** (Math.ceil(Math.log2(SIZE)) - L));
    const n = Math.ceil(size / 512);
    for (const c of conds) {
      const key = `${roi}/${c}/${L}`;
      if (prefetched.has(key)) continue;
      prefetched.add(key);
      fetch(dzi(roi, c)).catch(() => {});
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const img = new Image();
          (img as any).fetchPriority = 'low';
          img.decoding = 'async';
          img.src = `${BASE}tiles/${roi}/${c}_files/${L}/${i}_${j}.webp`;
        }
      }
    }
  }

  // ------------------------------------------------------------ state machine
  let shown: ViewState | null = null; // what the viewer displays
  let state: ViewState = readHash(Object.keys(rois));
  let pending: ViewState | null = null;
  let running = false;

  async function transition(from: ViewState | null, to: ViewState): Promise<void> {
    busy(true);
    try {
      if (!from || from.roi !== to.roi) await loadRoi(to, !from);
      else {
        if (from.left !== to.left) await swapLeft(to);
        if (from.right !== to.right) await swapRight(to);
      }
      const scan = !!to.nuclei && (!from || !from.nuclei);
      await setOverlay(to, scan);
    } finally {
      busy(false);
    }
  }
  async function run(): Promise<void> {
    running = true;
    while (pending) {
      const target = pending;
      pending = null;
      try {
        await transition(shown, target);
        shown = target;
      } catch (err) {
        console.error(err);
        toast('This image could not be loaded.');
      }
    }
    running = false;
  }
  function request(next: ViewState): void {
    state = next;
    writeHash(state);
    updatePanel(state);
    pending = next;
    if (!running) run();
    if (ready) idle(() => prefetch(state.roi, LEFT_ORDER.filter((c) => c !== state.left)));
  }

  // ------------------------------------------------------------ controls
  document.querySelectorAll<HTMLElement>('[data-left]').forEach((b) =>
    b.addEventListener('click', () => request({ ...state, left: b.dataset.left! })),
  );
  document.querySelectorAll<HTMLElement>('[data-right]').forEach((b) =>
    b.addEventListener('click', () => request({ ...state, right: b.dataset.right as ViewState['right'] })),
  );
  document.querySelectorAll<HTMLElement>('[data-roi]').forEach((b) => {
    b.addEventListener('click', () => request({ ...state, roi: b.dataset.roi! }));
    b.addEventListener('pointerenter', () => prefetch(b.dataset.roi!, [state.left, state.right]));
  });
  const nuclei = $<HTMLInputElement>('nuclei');
  nuclei.addEventListener('change', () => request({ ...state, nuclei: nuclei.checked }));
  nuclei.closest('label')!.addEventListener('pointerenter', () => {
    loadContours(BASE, state.roi, state.left).catch(() => {});
    loadContours(BASE, state.roi, state.right).catch(() => {});
  });
  // Requests from the Results (a WSI point or "Open these samples in the viewer") open an ROI.
  window.addEventListener('fadebench:roi', (e: Event) => {
    const roi = (e as CustomEvent).detail as string;
    if (!rois[roi]) return;
    request({ ...state, roi });
    window.dispatchEvent(new CustomEvent('fadebench:scroll-top'));
  });

  // Keyboard, while the focus is inside the viewer section
  $('top').addEventListener('keydown', (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      if (t === handle) return;
      setCurtain(curtain + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.1 : 0.02));
    } else if (e.key === '+' || e.key === '=') viewer.viewport.zoomBy(1.6);
    else if (e.key === '-' || e.key === '_') viewer.viewport.zoomBy(1 / 1.6);
    else if (e.key === '0') viewer.viewport.goHome();
    else if (e.key === 'n' || e.key === 'N') request({ ...state, nuclei: !state.nuclei });
    else if (/^[1-6]$/.test(e.key)) request({ ...state, left: LEFT_ORDER[Number(e.key) - 1] });
    else return;
    e.preventDefault();
  });

  // ------------------------------------------------------------ start
  // Order of loading: the first view; then (when idle) the Results code and data; then the
  // stage-level tiles of the other conditions of this ROI.
  setCurtain(0.5);
  updatePanel(state);
  pending = state;
  writeHash(state);
  run().then(() => {
    ready = true;
    (window as any).__fadebenchReady = true;
    window.dispatchEvent(new CustomEvent('fadebench:viewer-ready'));
    if (!reduced()) setTimeout(() => animateCurtain([0.5, 0.6, 0.5], 900), 250);
    setTimeout(() => idle(() => prefetch(state.roi, LEFT_ORDER.filter((c) => c !== state.left))), 1500);
  });
}

let ready = false;
