// OpenFreeMap / OpenMapTiles vector tiles (OpenStreetMap data, ODbL): read the "building" layer of one tile
// into plain footprints (rings in metres east/north of the tile centre) with heights. No library: a small protobuf reader.
import earcut from 'earcut';

function pbf(b) { let p = 0; const n = b.length;
  const varint = () => { let r = 0, s = 1, c; do { c = b[p++]; r += (c & 127) * s; s *= 128; } while (c >= 128); return r; };
  return { get end() { return p >= n; }, varint, key() { const k = varint(); return [k >>> 3, k & 7]; },
    bytes() { const l = varint(); const s = b.subarray(p, p + l); p += l; return s; },
    skip(w) { if (w === 0) varint(); else if (w === 1) p += 8; else if (w === 2) p += varint(); else if (w === 5) p += 4; },
    f64() { const v = new DataView(b.buffer, b.byteOffset + p, 8).getFloat64(0, true); p += 8; return v; },
    f32() { const v = new DataView(b.buffer, b.byteOffset + p, 4).getFloat32(0, true); p += 4; return v; } }; }
const td = new TextDecoder();
function value(b) { const r = pbf(b); let v = null; while (!r.end) { const [f, w] = r.key();
  if (f === 1) v = td.decode(r.bytes()); else if (f === 2) v = r.f32(); else if (f === 3) v = r.f64(); else if (f === 4 || f === 5) v = r.varint(); else if (f === 6) { const z = r.varint(); v = z % 2 ? -(z + 1) / 2 : z / 2; } else if (f === 7) v = !!r.varint(); else r.skip(w); } return v; }
function packed(b) { const r = pbf(b), o = []; while (!r.end) o.push(r.varint()); return o; }

// clip a ring to the tile square [0, E]^2 (Sutherland-Hodgman); edges on the square's border are later skipped as walls
function clip(ring, E) { let out = ring;
  for (const [ax, sg] of [[0, 1], [0, -1], [1, 1], [1, -1]]) { const lim = sg > 0 ? 0 : E, ins = (q) => (sg > 0 ? q[ax] >= lim : q[ax] <= lim), inp = out; out = [];
    for (let i = 0; i < inp.length; i++) { const a = inp[i], b = inp[(i + 1) % inp.length], ia = ins(a), ib = ins(b);
      if (ia) out.push(a); if (ia !== ib) { const t = (lim - a[ax]) / (b[ax] - a[ax]); out.push(ax === 0 ? [lim, a[1] + t * (b[1] - a[1])] : [a[0] + t * (b[0] - a[0]), lim]); } }
    if (out.length < 3) return null; } return out; }

// returns { lat0, lon0, mx, my, blds: [{ h, mh, polys: [[outer, ...holes]] (metres e/n), cx, cy }] }
export function ofmBuildings(buf, z, x, y) {
  const r = pbf(new Uint8Array(buf)), N = 2 ** z, lonOf = (u) => (u / N) * 360 - 180, latOf = (v) => Math.atan(Math.sinh(Math.PI * (1 - (2 * v) / N))) * 180 / Math.PI;
  const lat0 = latOf(y + 0.5), lon0 = lonOf(x + 0.5), mx = (360 / N) * 111320 * Math.cos(lat0 * Math.PI / 180), my = (latOf(y) - latOf(y + 1)) * 111320, blds = [];
  while (!r.end) { const [f, w] = r.key(); if (f !== 3) { r.skip(w); continue; }
    const L = pbf(r.bytes()); let name = '', E = 4096; const keys = [], vals = [], feats = [];
    while (!L.end) { const [g, w2] = L.key(); if (g === 1) name = td.decode(L.bytes()); else if (g === 2) feats.push(L.bytes()); else if (g === 3) keys.push(td.decode(L.bytes())); else if (g === 4) vals.push(value(L.bytes())); else if (g === 5) E = L.varint(); else L.skip(w2); }
    if (name !== 'building') continue;
    for (const fb of feats) { const F = pbf(fb); let tags = [], geom = [], type = 0;
      while (!F.end) { const [g, w2] = F.key(); if (g === 2) tags = packed(F.bytes()); else if (g === 3) type = F.varint(); else if (g === 4) geom = packed(F.bytes()); else F.skip(w2); }
      if (type !== 3) continue; const t = {}; for (let i = 0; i < tags.length; i += 2) t[keys[tags[i]]] = vals[tags[i + 1]];
      if (t.hide_3d) continue; const h = +t.render_height || 5, mh = +t.render_min_height || 0; if (h <= mh) continue;
      const rings = []; let cx = 0, cy = 0, ring = null;
      for (let i = 0; i < geom.length;) { const c = geom[i++], id = c & 7, cnt = c >> 3;
        if (id === 7) { if (ring && ring.length > 2) rings.push(ring); ring = null; continue; }
        for (let k = 0; k < cnt; k++) { const dx = geom[i++], dy = geom[i++]; cx += (dx >> 1) ^ -(dx & 1); cy += (dy >> 1) ^ -(dy & 1); if (id === 1) ring = []; ring.push([cx, cy]); } }
      const polys = []; let sx = 0, sy = 0, sn = 0;
      for (const rg of rings) { let a = 0; for (let i = 0, j = rg.length - 1; i < rg.length; j = i++) a += rg[j][0] * rg[i][1] - rg[i][0] * rg[j][1];
        const c = clip(rg, E); if (!c) continue; const m = c.map(([u, v]) => [(u / E - 0.5) * mx, (0.5 - v / E) * my]);
        if (a > 0) { polys.push([m]); for (const q of m) { sx += q[0]; sy += q[1]; sn++; } } else if (polys.length) polys[polys.length - 1].push(m); }
      if (polys.length) blds.push({ h, mh, polys, cx: sx / sn, cy: sy / sn, edge: (E / 2) / E * mx }); } }
  return { lat0, lon0, mx, my, blds };
}

// triangulate a footprint: roof triangles (flat) and wall quads; callback per vertex (east, north, height, nx, ny, nz)
export function ofmMesh(b, half, emit) {
  for (const P of b.polys) { const flat = [], holes = []; for (const r of P) { if (flat.length) holes.push(flat.length / 2); for (const q of r) flat.push(q[0], q[1]); }
    const ix = earcut(flat, holes); for (const k of ix) emit(flat[k * 2], flat[k * 2 + 1], b.h, 0, 0, 1);
    for (const r of P) for (let i = 0; i < r.length; i++) { const a = r[i], c = r[(i + 1) % r.length];
      const onB = (j) => Math.abs(a[j]) >= half[j] - 0.01 && Math.abs(c[j]) >= half[j] - 0.01 && Math.sign(a[j]) === Math.sign(c[j]); if (onB(0) || onB(1)) continue; // a cut at the tile border, not a real wall
      let nx = c[1] - a[1], ny = -(c[0] - a[0]); const l = Math.hypot(nx, ny); if (l < 0.05) continue; nx /= l; ny /= l;
      emit(a[0], a[1], b.mh, nx, ny, 0); emit(c[0], c[1], b.mh, nx, ny, 0); emit(c[0], c[1], b.h, nx, ny, 0);
      emit(a[0], a[1], b.mh, nx, ny, 0); emit(c[0], c[1], b.h, nx, ny, 0); emit(a[0], a[1], b.h, nx, ny, 0); } }
}
