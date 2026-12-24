// 形を作る小さな道具
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { S, worldUV, type Surface } from './materials';
import { cut } from './quality';

export type Vec3 = [number, number, number];

export function solid(geo: THREE.BufferGeometry, s: Surface, shadow = true): THREE.Mesh {
  const mesh = new THREE.Mesh(worldUV(geo, s.repeat), s.material);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  return mesh;
}

/** はしの位置で箱を作る。round を入れると角が丸くなる。 */
export function box(
  x0: number, x1: number, y0: number, y1: number, z0: number, z1: number,
  s: Surface, round = 0, shadow = true,
): THREE.Mesh {
  const [w, h, d] = [x1 - x0, y1 - y0, z1 - z0];
  const geo = round > 0 ? new RoundedBoxGeometry(w, h, d, cut(3, 0.4, 1), round) : new THREE.BoxGeometry(w, h, d);
  geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return solid(geo, s, shadow);
}

/** 点をつないだ丸い棒 */
export function pipe(points: Vec3[], radius: number, s: Surface = S.steel, bend = 0.06): THREE.Mesh {
  const v = points.map((p) => new THREE.Vector3(...p));
  const path = new THREE.CurvePath<THREE.Vector3>();
  let from = v[0];
  for (let i = 1; i < v.length - 1; i++) {
    const a = v[i].clone().add(v[i - 1].clone().sub(v[i]).setLength(bend));
    const b = v[i].clone().add(v[i + 1].clone().sub(v[i]).setLength(bend));
    path.add(new THREE.LineCurve3(from, a));
    path.add(new THREE.QuadraticBezierCurve3(a, v[i], b));
    from = b;
  }
  path.add(new THREE.LineCurve3(from, v[v.length - 1]));
  const geo = new THREE.TubeGeometry(path, Math.max(1, (v.length - 2) * cut(24, 0.45, 8)), radius, cut(12, 0.6, 6));
  const mesh = new THREE.Mesh(geo, s.material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** 上から見た形を、高さ y0〜y1 の立体にする。角は少し丸い。 */
export function extrudeUp(shape: THREE.Shape, y0: number, y1: number, s: Surface, bevel = 0.012, curveSegments = 12) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: y1 - y0 - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel,
    bevelSegments: cut(3, 0.4, 1),
    curveSegments: cut(curveSegments, 0.6, 5),
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, y1 - bevel, 0);
  return solid(geo, s);
}

/** 動かない物を、同じ素材ごとに1つにまとめる。描く回数がへって軽くなる。 */
export function mergeStatic(root: THREE.Object3D): THREE.Group {
  root.updateMatrixWorld(true);
  const groups = new Map<string, { material: THREE.Material; cast: boolean; list: THREE.BufferGeometry[] }>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const material = o.material as THREE.Material;
    const key = `${material.uuid}${o.castShadow}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { material, cast: o.castShadow, list: [] }));
    const geo = (o.geometry as THREE.BufferGeometry).index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    geo.clearGroups();
    geo.applyMatrix4(o.matrixWorld);
    g.list.push(geo);
  });
  const out = new THREE.Group();
  for (const { material, cast, list } of groups.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(list)!, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    // すけて見える物は、最後に描く
    if (material.transparent) mesh.renderOrder = 2;
    out.add(mesh);
  }
  return out;
}
