import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { DataSource, Pipeline, Workspace } from '../lib/types';
import type { SourceAnalysis } from '../lib/calc';
import { fmtGB, fmtPct } from '../lib/calc';
import { DESTINATIONS, PIPELINE_ORDER } from '../kb/xsiam';

interface Props {
  ws: Workspace;
  analyses: Map<string, SourceAnalysis>;
  onUpdateSource: (s: DataSource) => void;
  onUpdateWorkspace: (p: Partial<Workspace>) => void;
  onOpenSource: (id: string) => void;
}

export function PipelineDiagram({ ws, analyses, onUpdateSource, onUpdateWorkspace, onOpenSource }: Props) {
  const allPipes = ws.sources.flatMap((s) => s.pipelines);
  const missing = allPipes.filter((p) => !p.destination);
  const [setupOpen, setSetupOpen] = useState(!ws.diagramInitialized || missing.length > 0);
  const initDraft = () => Object.fromEntries(allPipes.map((p) => [p.id, p.destination as string]));
  const [draft, setDraft] = useState<Record<string, string>>(initDraft);

  if (allPipes.length === 0) return <div className="card"><p className="muted">Add data sources first. The diagram shows every pipeline of every data source.</p></div>;

  if (setupOpen) {
    const ready = allPipes.every((p) => draft[p.id]);
    return (
      <div className="card setup">
        <h3>Assign a destination for each pipeline</h3>
        <p className="muted small">Supported destinations from the documentation: Cortex XSIAM Analytics tier or Data Lake tier. In XSIAM the tier follows the parsing rule of each pipeline. You can change them later.</p>
        {ws.sources.map((s) => (
          <div key={s.id} className="setup-src">
            <div className="muted small" style={{ marginTop: 8 }}>{s.name} · {s.vendor} / {s.product}</div>
            {s.pipelines.map((p) => (
              <div key={p.id} className="setup-row">
                <span><b>{p.name}</b></span>
                <select value={draft[p.id] ?? ''} onChange={(e) => setDraft({ ...draft, [p.id]: e.target.value })}>
                  <option value="">Select destination…</option>
                  {DESTINATIONS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                </select>
              </div>
            ))}
          </div>
        ))}
        <button className="btn primary" disabled={!ready} onClick={() => {
          ws.sources.forEach((s) => {
            if (s.pipelines.some((p) => draft[p.id] !== p.destination)) {
              onUpdateSource({ ...s, pipelines: s.pipelines.map((p) => ({ ...p, destination: draft[p.id] as Pipeline['destination'] })) });
            }
          });
          onUpdateWorkspace({ diagramInitialized: true });
          setSetupOpen(false);
        }}>Generate diagram</button>
      </div>
    );
  }

  return (
    <div className="diagram-wrap">
      <div className="diagram-toolbar">
        <span className="muted small">{PIPELINE_ORDER.join(' → ')} · drag to orbit, scroll to zoom, click a source to edit it</span>
        <button className="btn ghost" onClick={() => { setDraft(initDraft()); setSetupOpen(true); }}>Edit destinations</button>
      </div>
      <Scene ws={ws} analyses={analyses} onOpenSource={onOpenSource} />
    </div>
  );
}

function label(html: string, cls = 'lbl') {
  const div = document.createElement('div');
  div.className = cls;
  div.innerHTML = html;
  return new CSS2DObject(div);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function Scene({ ws, analyses, onOpenSource }: { ws: Workspace; analyses: Map<string, SourceAnalysis>; onOpenSource: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const openRef = useRef(onOpenSource);
  openRef.current = onOpenSource;

  useEffect(() => {
    const el = ref.current!;
    const w = el.clientWidth, h = el.clientHeight;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b1220');
    scene.fog = new THREE.Fog('#0b1220', 40, 90);
    const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 200);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.setSize(w, h);
    el.appendChild(renderer.domElement);
    const lr = new CSS2DRenderer();
    lr.setSize(w, h);
    lr.domElement.className = 'label-layer';
    el.appendChild(lr.domElement);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;

    scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const dl = new THREE.DirectionalLight(0xffffff, 1.2);
    dl.position.set(5, 10, 12);
    scene.add(dl);
    const grid = new THREE.GridHelper(60, 30, 0x1e2a44, 0x141d31);
    grid.position.y = -0.01;
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -2;
    scene.add(grid);

    const sources = ws.sources;
    const rows: { srcIdx: number; p: Pipeline }[] = [];
    const srcRows: number[][] = [];
    sources.forEach((s, si) => {
      srcRows[si] = [];
      (s.pipelines.length ? s.pipelines : []).forEach((p) => { srcRows[si].push(rows.length); rows.push({ srcIdx: si, p }); });
    });
    const gap = 1.2; // extra space between sources
    const spacing = 2.6;
    const rowY: number[] = [];
    let cursor = 0;
    rows.forEach((r, i) => {
      if (i > 0 && rows[i - 1].srcIdx !== r.srcIdx) cursor += gap;
      rowY.push(-cursor);
      cursor += spacing;
    });
    const mid = rowY.length ? (rowY[0] + rowY[rowY.length - 1]) / 2 : 0;
    for (let i = 0; i < rowY.length; i++) rowY[i] -= mid;
    const n = Math.max(1, rows.length);
    const srcY = (si: number) => (srcRows[si].length ? (rowY[srcRows[si][0]] + rowY[srcRows[si][srcRows[si].length - 1]]) / 2 : 0);
    const X = { src: -12, filter: -5, parse: 1.5, dest: 9 };
    const maxGB = Math.max(1, ...sources.map((s) => analyses.get(s.id)?.dailyGB ?? 0));
    const radius = (gb: number) => 0.05 + 0.35 * Math.sqrt(Math.max(gb, 0) / maxGB);

    const clickable: THREE.Object3D[] = [];
    const flows: { curve: THREE.Curve<THREE.Vector3>; dots: THREE.Mesh[]; speed: number }[] = [];
    const disposables: { dispose: () => void }[] = [];
    const mat = (color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.1, ...opts });
      disposables.push(m);
      return m;
    };
    const geo = <T extends THREE.BufferGeometry>(g: T) => { disposables.push(g); return g; };

    // Destination containers
    const destIds = DESTINATIONS.map((d) => d.id) as string[];
    const usedDest = [...new Set(rows.map((r) => r.p.destination || 'unassigned'))].sort((a, b) => destIds.indexOf(a) - destIds.indexOf(b));
    const destY: Record<string, number> = {};
    const span = Math.max(rowY.length ? rowY[0] - rowY[rowY.length - 1] : 0, 4);
    void n;
    usedDest.forEach((d, i) => {
      const y = usedDest.length === 1 ? 0 : span / 2 - (i * span) / (usedDest.length - 1);
      destY[d] = y;
      const info = DESTINATIONS.find((x) => x.id === d);
      const color = info?.color ?? '#888888';
      const box = new THREE.Mesh(geo(new THREE.BoxGeometry(3.2, 2.2, 1.2)), mat(color, { transparent: true, opacity: 0.85 }));
      box.position.set(X.dest + 1.2, y, 0);
      scene.add(box);
      const inGB = rows.filter((r) => (r.p.destination || 'unassigned') === d).reduce((a, r) => a + (analyses.get(sources[r.srcIdx].id)?.pipelines.find((x) => x.pipeline.id === r.p.id)?.ingestedGBday ?? 0), 0);
      const l = label(`<b>${info ? 'Cortex XSIAM' : 'Unassigned'}</b><br>${info?.short ?? 'Pick a destination'}<br><span>${fmtGB(inGB)}/day</span>`, 'lbl dest');
      l.position.set(0, 0, 0.7);
      box.add(l);
    });

    // Dropped sink
    const totalSaved = sources.reduce((a, s) => a + (analyses.get(s.id)?.droppedGBday ?? 0), 0);
    const sinkY = -(span / 2) - 4;
    const sink = new THREE.Mesh(geo(new THREE.CylinderGeometry(1.1, 0.6, 1.2, 32)), mat('#f59e0b', { transparent: true, opacity: 0.8 }));
    sink.position.set(X.filter + 1.8, sinkY, -1.2);
    scene.add(sink);
    const sl = label(`<b>Dropped</b><br>before ingestion<br><span>${fmtGB(totalSaved)}/day</span>`, 'lbl sink');
    sl.position.set(0, -1.3, 0);
    sink.add(sl);

    const addFlow = (pts: THREE.Vector3[], gb: number, color: string, opacity = 0.35) => {
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.3);
      const tube = new THREE.Mesh(geo(new THREE.TubeGeometry(curve, 64, radius(gb), 12, false)), mat(color, { transparent: true, opacity, emissive: color, emissiveIntensity: 0.2 }));
      scene.add(tube);
      const count = Math.max(2, Math.round(3 + 12 * Math.sqrt(gb / maxGB)));
      const dots: THREE.Mesh[] = [];
      const dg = geo(new THREE.SphereGeometry(Math.max(0.06, radius(gb) * 0.6), 10, 10));
      const dm = mat(color, { emissive: color, emissiveIntensity: 0.9 });
      for (let i = 0; i < count; i++) {
        const d = new THREE.Mesh(dg, dm);
        d.userData.t = i / count;
        scene.add(d);
        dots.push(d);
      }
      flows.push({ curve, dots, speed: 0.08 + 0.12 * Math.sqrt(gb / maxGB) });
    };

    // Vendor containers
    const vendors = new Map<string, number[]>();
    sources.forEach((s, i) => { const v = s.vendor || 'Unknown vendor'; vendors.set(v, [...(vendors.get(v) ?? []), i]); });
    vendors.forEach((idx, v) => {
      const ys = idx.flatMap((si) => (srcRows[si].length ? srcRows[si].map((r) => rowY[r]) : [srcY(si)]));
      const top = Math.max(...ys), bot = Math.min(...ys);
      const c = new THREE.Mesh(geo(new THREE.BoxGeometry(4.4, top - bot + 2.4, 0.2)), mat('#1e293b', { transparent: true, opacity: 0.6 }));
      c.position.set(X.src, (top + bot) / 2, -0.8);
      scene.add(c);
      const l = label(esc(v), 'lbl vendor');
      l.position.set(0, (top - bot) / 2 + 1.4, 0);
      c.add(l);
    });

    const pillGeo = geo(new THREE.CapsuleGeometry(0.45, 1.6, 8, 16));
    sources.forEach((s, si) => {
      const a = analyses.get(s.id);
      const y0 = srcY(si);
      const raw = a?.dailyGB ?? 0;
      const node = new THREE.Mesh(geo(new THREE.BoxGeometry(3.6, Math.max(1.3, srcRows[si].length * spacing - 1.1), 0.8)), mat('#334155'));
      node.position.set(X.src, y0, 0);
      node.userData = { sourceId: s.id, base: '#334155' };
      clickable.push(node);
      scene.add(node);
      node.add(label(`<b>${esc(s.name)}</b><br>${esc(s.product || '')} · ${fmtGB(raw)}/day${s.pipelines.length > 1 ? `<br>${s.pipelines.length} pipelines` : ''}`, 'lbl src'));

      srcRows[si].forEach((ri) => {
        const p = rows[ri].p;
        const y = rowY[ri];
        const pa = a?.pipelines.find((x) => x.pipeline.id === p.id);
        const ing = pa?.ingestedGBday ?? 0;
        const dKey = p.destination || 'unassigned';
        const dColor = DESTINATIONS.find((d) => d.id === p.destination)?.color ?? '#888888';

        const filter = new THREE.Mesh(pillGeo, mat('#f59e0b'));
        filter.rotation.z = Math.PI / 2;
        filter.position.set(X.filter, y, 0);
        scene.add(filter);
        filter.add(label(`<b>${esc(p.name)}</b><br>keeps ${fmtPct(pa?.share ?? 0)}${p.samplingRatio < 100 ? ` · sample ${p.samplingRatio}%` : ''}`, 'lbl pill'));

        const parse = new THREE.Mesh(pillGeo, mat('#8b5cf6'));
        parse.rotation.z = Math.PI / 2;
        parse.position.set(X.parse, y, 0);
        scene.add(parse);
        parse.add(label(`Parsing rule${p.destination === 'datalake' ? ' (tier=lake)' : ''}<br><b>${fmtGB(ing)}/day</b>`, 'lbl pill'));

        addFlow([new THREE.Vector3(X.src + 1.8, y0, 0), new THREE.Vector3((X.src + X.filter) / 2, (y0 + y) / 2, 0.2), new THREE.Vector3(X.filter - 1.3, y, 0)], raw / Math.max(1, srcRows[si].length), '#94a3b8');
        addFlow([new THREE.Vector3(X.filter + 1.3, y, 0), new THREE.Vector3(X.parse - 1.3, y, 0)], ing, dColor);
        const dy = destY[dKey];
        addFlow([new THREE.Vector3(X.parse + 1.3, y, 0), new THREE.Vector3((X.parse + X.dest) / 2 + 1, (y + dy) / 2, 0.3), new THREE.Vector3(X.dest - 0.4, dy, 0)], ing, dColor, 0.45);
      });

      const dropped = a?.droppedGBday ?? 0;
      const lastRow = srcRows[si][srcRows[si].length - 1];
      const yl = lastRow !== undefined ? rowY[lastRow] : y0;
      if (dropped > 0) addFlow([new THREE.Vector3(X.filter + 0.6, yl - 0.3, 0), new THREE.Vector3(X.filter + 1.8, yl - 1.2, -1.2), new THREE.Vector3(X.filter + 1.8, (yl + sinkY) / 2, -1.2), new THREE.Vector3(X.filter + 1.8, sinkY + 0.6, -1.2)], dropped, '#f59e0b', 0.25);
    });

    // Fit camera
    // Fit camera: far enough to show the full height and the full width (sources to destinations), so narrow screens see everything.
    const height = span + 12;
    const fit = () => {
      const halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const forWidth = 17.5 / (halfTan * camera.aspect);
      camera.position.set(0, -2, Math.max(28, height * 1.25, forWidth));
      controls.target.set(0, -2, 0);
      controls.update();
    };
    fit();

    // Labels are HTML with a fixed pixel size: scale them with the projected size of a world unit,
    // so they don't overlap when the scene is small (phones) or zoomed out.
    const scaleLabels = () => {
      const dist = camera.position.distanceTo(controls.target);
      const ppu = el.clientHeight / (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
      el.style.setProperty('--s', String(Math.min(1.2, Math.max(0.5, ppu / 30))));
    };
    scaleLabels();
    controls.addEventListener('change', scaleLabels);

    const ray = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    let hovered: THREE.Mesh | null = null;
    const toMouse = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(mouse, camera);
      return ray.intersectObjects(clickable)[0]?.object as THREE.Mesh | undefined;
    };
    const onMove = (e: PointerEvent) => {
      const hit = toMouse(e);
      if (hovered && hovered !== hit) (hovered.material as THREE.MeshStandardMaterial).color.set(hovered.userData.base);
      hovered = hit ?? null;
      if (hovered) (hovered.material as THREE.MeshStandardMaterial).color.set('#0ea5e9');
      renderer.domElement.style.cursor = hovered ? 'pointer' : 'grab';
    };
    let downAt = 0;
    const onDown = () => { downAt = performance.now(); };
    const onUp = (e: PointerEvent) => {
      if (performance.now() - downAt > 250) return;
      const hit = toMouse(e);
      if (hit?.userData.sourceId) openRef.current(hit.userData.sourceId);
    };
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    const clock = new THREE.Clock();
    let raf = 0;
    const tick = () => {
      const dt = clock.getDelta();
      for (const f of flows) {
        for (const d of f.dots) {
          d.userData.t = (d.userData.t + dt * f.speed) % 1;
          d.position.copy(f.curve.getPointAt(d.userData.t));
        }
      }
      controls.update();
      renderer.render(scene, camera);
      lr.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    tick();

    const ro = new ResizeObserver(() => {
      const W = el.clientWidth, H = el.clientHeight;
      const changed = Math.abs(camera.aspect - W / H) > 0.01;
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
      if (changed) fit();
      scaleLabels();
      renderer.setSize(W, H);
      lr.setSize(W, H);
    });
    ro.observe(el);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      el.innerHTML = '';
    };
  }, [ws, analyses]);

  return <div ref={ref} className="scene" />;
}
