/**
 * A small rasterizer for the tests: the outlines of an SVG group (absolute M,
 * L, Q, Z, as qcf.js writes them) filled on a pixel grid by the nonzero rule,
 * then grown by a disc. A round-joined stroke of width w around a filled shape
 * covers exactly that shape grown by a disc of radius w/2, so this shows what
 * a thicker pen does to the letters without a browser.
 */
'use strict';

/* Path data as closed polygons, curves flattened */
function polygons(d) {
  const nums = (t) => t.trim().split(/[\s,]+/).map(Number);
  const out = [];
  let cur = null, last = null;
  for (const m of d.matchAll(/([MLQZ])([^MLQZ]*)/g)) {
    const [cmd, args] = [m[1], m[2] ? nums(m[2]) : []];
    if (cmd === 'M') { cur = [[args[0], args[1]]]; out.push(cur); last = cur[0]; }
    else if (cmd === 'L') { last = [args[0], args[1]]; cur.push(last); }
    else if (cmd === 'Q') {
      const [cx, cy, x, y] = args, [x0, y0] = last;
      for (let i = 1; i <= 8; i++) {
        const t = i / 8, u = 1 - t;
        cur.push([u * u * x0 + 2 * u * t * cx + t * t * x, u * u * y0 + 2 * u * t * cy + t * t * y]);
      }
      last = [x, y];
    }
  }
  return out;
}

/** A grid of 0/1, `scale` cells a pixel, the paths filled by the nonzero rule. */
function fill(paths, scale) {
  const polys = paths.flatMap(polygons).map((p) => p.map(([x, y]) => [x * scale, y * scale]));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const pad = 12;
  const W = Math.ceil(x1 - x0) + 2 * pad, H = Math.ceil(y1 - y0) + 2 * pad;
  const ox = x0 - pad, oy = y0 - pad;
  const grid = new Uint8Array(W * H);
  for (let row = 0; row < H; row++) {
    const y = oy + row + 0.5;
    const xs = [];
    for (const p of polys) {
      for (let i = 0; i < p.length; i++) {
        const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length];
        if ((ay <= y) !== (by <= y)) xs.push({ x: ax + (y - ay) / (by - ay) * (bx - ax), w: by > ay ? 1 : -1 });
      }
    }
    xs.sort((a, b) => a.x - b.x);
    let wind = 0;
    for (let i = 0; i < xs.length - 1; i++) {
      wind += xs[i].w;
      if (wind !== 0) {
        const from = Math.max(0, Math.ceil(xs[i].x - ox - 0.5)), to = Math.min(W - 1, Math.floor(xs[i + 1].x - ox - 0.5));
        for (let c = from; c <= to; c++) grid[row * W + c] = 1;
      }
    }
  }
  return { grid, W, H };
}

/** The grid grown by a disc of radius r cells. */
function grow({ grid, W, H }, r) {
  const out = new Uint8Array(W * H);
  const R = Math.ceil(r), offs = [];
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= r * r) offs.push([dx, dy]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!grid[y * W + x]) continue;
    for (const [dx, dy] of offs) {
      const X = x + dx, Y = y + dy;
      if (X >= 0 && Y >= 0 && X < W && Y < H) out[Y * W + X] = 1;
    }
  }
  return { grid: out, W, H };
}

/** How many separate pieces of ink (8-connected), the specks under `min` cells left out. */
function pieces({ grid, W, H }, min = 4) {
  const seen = new Uint8Array(W * H);
  let n = 0;
  const stack = [];
  for (let i = 0; i < W * H; i++) {
    if (!grid[i] || seen[i]) continue;
    let size = 0;
    stack.push(i); seen[i] = 1;
    while (stack.length) {
      const j = stack.pop(); size++;
      const x = j % W, y = (j - x) / W;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, k = Y * W + X;
        if (X >= 0 && Y >= 0 && X < W && Y < H && grid[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
      }
    }
    if (size >= min) n++;
  }
  return n;
}

module.exports = { fill, grow, pieces };
