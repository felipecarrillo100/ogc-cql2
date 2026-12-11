/**
 * `evaluate`, S_INTERSECTS: planar, boundaries included, as Simple Features and GEOS define it; heights ignored.
 * The cases each engine must decide the same way: on an edge, in a hole, touching at a vertex, along an edge,
 * containment without crossing, collections, boxes across the antimeridian. The differential test against PostGIS is
 * in demo-server/test/spatial.test.ts; the standard's own Natural Earth test in test/naturalearth.test.ts.
 */
import { describe, expect, it } from "vitest";
import type { Cql2Filter } from "ogc-cql2";
import { evaluate } from "ogc-cql2/evaluate";

const square = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const polygon = (...rings: number[][][]) => ({ type: "Polygon", coordinates: rings });
const point = (x: number, y: number, z?: number) => ({ type: "Point", coordinates: z === undefined ? [x, y] : [x, y, z] });
const line = (...ps: number[][]) => ({ type: "LineString", coordinates: ps });

/** S_INTERSECTS(geometry, literal) on a feature whose geometry is `geometry`. */
const meets = (geometry: unknown, literal: unknown) =>
  evaluate({ op: "s_intersects", args: [{ property: "geometry" }, literal] } as Cql2Filter, { type: "Feature", properties: {}, geometry });

const withHole = polygon(square(0, 0, 10, 10), square(4, 4, 6, 6));

describe("S_INTERSECTS: points and polygons", () => {
  it.each([
    ["inside", point(1, 1), true],
    ["on an edge", point(10, 5), true],
    ["on a corner", point(10, 10), true],
    ["outside", point(11, 5), false],
    ["in the hole", point(5, 5), false],
    ["on the hole's edge", point(4, 5), true],
    ["just outside, by a hair", point(10 + 1e-12, 5), false],
  ])("a point %s", (_, p, expected) => {
    expect(meets(withHole, p)).toBe(expected);
    expect(meets(p, withHole)).toBe(expected); // symmetric
  });

  it("decided exactly: points that a plain floating-point test puts on a line, but aren't (as PostGIS decides)", () => {
    // Found by search: the naive orientation is 0 for these, the exact one isn't; PostGIS agrees with the exact one.
    const a1 = [-94.03525202997778, 33.20502333853904], b1 = [-90.90271337719078, 35.849182826111964];
    const c1 = point(-93.68129395397237, 33.50379749860889);
    expect(meets(line(a1, b1), c1)).toBe(false);
    expect(meets(polygon([a1, b1, [a1[0]! - 1, a1[1]! + 1], a1]), c1)).toBe(false); // just outside the triangle
    const a2 = [-99.42375842983093, 37.574333100300365], b2 = [-94.17533117237825, 35.245388535325716];
    const c2 = point(-96.65011712884578, 36.34355357030955);
    expect(meets(line(a2, b2), c2)).toBe(false);
    expect(meets(polygon([a2, b2, [a2[0]! - 1, a2[1]! + 1], a2]), c2)).toBe(true); // just inside it
  });

  it("an edge that isn't axis-aligned: the exact midpoint is on it", () => {
    const triangle = polygon([[0, 0], [3, 1], [0, 2], [0, 0]]);
    expect(meets(triangle, point(1.5, 0.5))).toBe(true); // on the edge (0,0)–(3,1)
    expect(meets(triangle, point(1.5, 0.5 - 1e-15))).toBe(false); // just below it
  });
});

describe("S_INTERSECTS: lines", () => {
  const box = polygon(square(0, 0, 10, 10));
  it.each([
    ["crossing", line([-1, 5], [11, 5]), true],
    ["touching a vertex", line([10, 10], [12, 12]), true],
    ["along an edge", line([10, 2], [10, 8]), true],
    ["inside, without crossing", line([2, 2], [3, 3]), true],
    ["outside", line([11, 0], [11, 10]), false],
    ["in the hole, without touching it", line([4.5, 4.5], [5.5, 5.5]), "hole"],
  ])("a line %s", (_, l, expected) => {
    if (expected === "hole") return expect(meets(withHole, l)).toBe(false);
    expect(meets(box, l)).toBe(expected);
  });

  it("two lines: crossing, collinear overlapping, collinear apart, sharing an endpoint, parallel", () => {
    expect(meets(line([0, 0], [2, 2]), line([0, 2], [2, 0]))).toBe(true);
    expect(meets(line([0, 0], [2, 0]), line([1, 0], [3, 0]))).toBe(true);
    expect(meets(line([0, 0], [1, 0]), line([2, 0], [3, 0]))).toBe(false);
    expect(meets(line([0, 0], [1, 1]), line([1, 1], [2, 0]))).toBe(true);
    expect(meets(line([0, 0], [1, 0]), line([0, 1], [1, 1]))).toBe(false);
  });
});

describe("S_INTERSECTS: polygons", () => {
  it("overlapping, touching at a corner or along an edge, one inside the other, one in the other's hole, apart", () => {
    const a = polygon(square(0, 0, 10, 10));
    expect(meets(a, polygon(square(5, 5, 15, 15)))).toBe(true);
    expect(meets(a, polygon(square(10, 10, 20, 20)))).toBe(true);
    expect(meets(a, polygon(square(10, 0, 20, 10)))).toBe(true);
    expect(meets(a, polygon(square(2, 2, 3, 3)))).toBe(true); // inside, no edge crosses
    expect(meets(polygon(square(2, 2, 3, 3)), a)).toBe(true); // containing
    expect(meets(withHole, polygon(square(4.5, 4.5, 5.5, 5.5)))).toBe(false); // in the hole
    expect(meets(a, polygon(square(11, 11, 12, 12)))).toBe(false);
  });
});

describe("S_INTERSECTS: boxes, collections, heights, and what isn't a geometry", () => {
  it("a box; a box across the antimeridian is two boxes", () => {
    expect(meets(point(5, 45), { bbox: [0, 40, 10, 50] })).toBe(true);
    expect(meets(point(175, 0), { bbox: [170, -10, -170, 10] })).toBe(true);
    expect(meets(point(-175, 0), { bbox: [170, -10, -170, 10] })).toBe(true);
    expect(meets(point(0, 0), { bbox: [170, -10, -170, 10] })).toBe(false);
    expect(meets(point(5, 45), { bbox: [0, 40, -100, 10, 50, 100] })).toBe(true); // 6 numbers: heights ignored
  });

  it("multi-geometries and collections: any member", () => {
    const multi = { type: "MultiPoint", coordinates: [[50, 50], [5, 5]] };
    expect(meets(multi, { bbox: [0, 0, 10, 10] })).toBe(true);
    const collection = { type: "GeometryCollection", geometries: [point(50, 50), line([20, 20], [30, 30])] };
    expect(meets(collection, { bbox: [0, 0, 10, 10] })).toBe(false);
    expect(meets(collection, { bbox: [25, 25, 26, 26] })).toBe(true);
    expect(meets({ type: "MultiPolygon", coordinates: [[square(0, 0, 1, 1)], [square(5, 5, 6, 6)]] }, point(5.5, 5.5))).toBe(true);
  });

  it("heights are ignored (2D): a point 500 m up still lies over the area", () => {
    expect(meets(point(5, 5, 500), polygon(square(0, 0, 10, 10)))).toBe(true);
  });

  it("no geometry is NULL; something that isn't a GeoJSON geometry is NULL (a type mismatch)", () => {
    expect(meets(null, { bbox: [0, 0, 1, 1] })).toBe(null);
    expect(meets(undefined, { bbox: [0, 0, 1, 1] })).toBe(null);
    expect(meets({ type: "Point", coordinates: ["a", 1] }, { bbox: [0, 0, 1, 1] })).toBe(null);
    expect(meets("POINT(0 0)", { bbox: [0, 0, 1, 1] })).toBe(null);
    expect(meets({ type: "MultiPolygon", coordinates: [] }, { bbox: [0, 0, 1, 1] })).toBe(false); // empty: nothing to meet
    expect(meets({ type: "Point", coordinates: [] }, { bbox: [0, 0, 1, 1] })).toBe(false); // an empty Point, as GDAL writes it
  });

  it("geometryProperty and getProperty: where the geometry is read", () => {
    const filter = { op: "s_intersects", args: [{ property: "where" }, { bbox: [0, 0, 1, 1] }] } as Cql2Filter;
    const f = { type: "Feature", geometry: point(9, 9), properties: { where: point(0.5, 0.5) } };
    expect(evaluate(filter, f)).toBe(true); // a property holding a geometry
    expect(evaluate(filter, f, { geometryProperty: "where" })).toBe(false); // now `where` means feature.geometry
    const plain = { shape: point(0.5, 0.5) };
    expect(evaluate(filter, plain, { getProperty: (x, name) => (name === "where" ? x.shape : undefined) })).toBe(true);
  });
});

// --- A large literal: a box per polygon, an index of edges by height in each large ring ------------------------------
// (the answers are those of a plain scan over every segment and polygon; these are the places a shortcut could slip)

/** A ring of `n` vertices round (cx, cy), on whole numbers, wobbling in and out so that its edges differ in length. */
const roundRing = (cx: number, cy: number, r: number, n: number) => {
  const ring: number[][] = [];
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n;
    const rr = r * (1 + 0.2 * Math.sin(7 * t));
    ring.push([Math.round(cx + rr * Math.cos(t)), Math.round(cy + rr * Math.sin(t))]);
  }
  ring.push(ring[0]!);
  return ring;
};

describe("S_INTERSECTS: polygon boxes", () => {
  const triangle = polygon([[0, 0], [10, 0], [0, 10], [0, 0]]);
  const far = polygon(square(60, 60, 70, 70));

  it.each([
    ["on its box's corner, outside it", point(10, 10), false],
    ["on its box's corner, a vertex", point(10, 0), true],
    ["on its box's edge, outside it", point(10, 5), false],
    ["on its hypotenuse, inside the box", point(5, 5), true],
    ["on the box's left edge", point(0, 3), true],
    ["in the box's corner it doesn't cover", point(9, 9), false],
    ["in the second polygon only", point(65, 65), true],
    ["between the two", point(30, 30), false],
  ])("a MultiPolygon, a point %s", (_, p, expected) => {
    const literal = { type: "MultiPolygon", coordinates: [triangle.coordinates, far.coordinates] };
    expect(meets(p, literal)).toBe(expected);
    expect(meets(literal, p)).toBe(expected);
  });

  it("a line or polygon feature against a MultiPolygon: only the polygons whose box it reaches count", () => {
    const literal = { type: "MultiPolygon", coordinates: [triangle.coordinates, far.coordinates] };
    expect(meets(line([-5, 5], [5, 5]), literal)).toBe(true); // crosses the first
    expect(meets(line([30, 0], [30, 80]), literal)).toBe(false); // between them, over both boxes' heights
    expect(meets(line([9, 9], [61, 61]), literal)).toBe(true); // ends inside the second
    expect(meets(line([10, 10], [20, 20]), literal)).toBe(false); // touches the first's box corner only
    expect(meets(polygon(square(8, 8, 20, 20)), literal)).toBe(false); // covers the first's box corner, not the triangle
    expect(meets(polygon(square(-5, -5, 20, 20)), literal)).toBe(true); // contains the first
    expect(meets(polygon(square(64, 64, 66, 66)), literal)).toBe(true); // inside the second, no boundary meets
  });

  it("the literal's line segments are still tested, beside its polygons", () => {
    const literal = { type: "GeometryCollection", geometries: [line([20, 0], [20, 10]), triangle] };
    expect(meets(point(20, 4), literal)).toBe(true);
    expect(meets(point(5, 5), literal)).toBe(true);
    expect(meets(point(15, 5), literal)).toBe(false);
  });
});

describe("S_INTERSECTS: a large ring (indexed by height)", () => {
  const outer = roundRing(45, 45, 30, 200);
  const hole = roundRing(45, 45, 9, 70);
  const literal = polygon(outer, hole);

  it("every vertex of the ring and of the hole is on the polygon", () => {
    for (const v of [...outer, ...hole]) expect(meets(point(v[0]!, v[1]!), literal)).toBe(true);
  });

  it("the middle of an edge is on the polygon when it is exactly on the edge", () => {
    let checked = 0;
    for (let i = 0; i + 1 < outer.length; i++) {
      const [a, b] = [outer[i]!, outer[i + 1]!];
      if ((a[0]! + b[0]!) % 2 === 0 && (a[1]! + b[1]!) % 2 === 0) {
        expect(meets(point((a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2), literal)).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it("outside the ring by a hair, and in the hole, is outside; between them is inside", () => {
    const minX = Math.min(...outer.map((v) => v[0]!));
    const top = outer.reduce((m, v) => (v[1]! > m[1]! ? v : m));
    expect(meets(point(minX - 1e-9, 45), literal)).toBe(false);
    expect(meets(point(top[0]!, top[1]! + 1e-9), literal)).toBe(false);
    expect(meets(point(45, 45), literal)).toBe(false); // in the hole
    expect(meets(point(45, 62), literal)).toBe(true); // between the hole and the ring
    expect(meets(point(89, 45), literal)).toBe(false);
  });

  it("a feature's ring left open (data is read as it comes) is closed by its last edge for what is inside, but that edge isn't a segment", () => {
    const open = roundRing(45, 45, 30, 100).slice(0, -1);
    const first = open[0]!;
    const last = open[open.length - 1]!;
    expect(meets(polygon(open), point(first[0]!, first[1]!))).toBe(true);
    expect(meets(polygon(open), point(45, 45))).toBe(true);
    if ((first[0]! + last[0]!) % 2 === 0 && (first[1]! + last[1]!) % 2 === 0) {
      expect(meets(polygon(open), point((first[0]! + last[0]!) / 2, (first[1]! + last[1]!) / 2))).toBe(true); // inside
    }
  });

  it("a feature's open ring: the edge that closes it decides what is inside, but a point on it is not on the polygon", () => {
    // Three sides of a square, 25 vertices to a side; the fourth, x = 20 from y = 20 down to y = 0, closes it.
    const side = (from: number[], to: number[]) =>
      Array.from({ length: 25 }, (_, i) => [from[0]! + ((to[0]! - from[0]!) * i) / 25, from[1]! + ((to[1]! - from[1]!) * i) / 25]);
    const open = [...side([20, 0], [0, 0]), ...side([0, 0], [0, 20]), ...side([0, 20], [20, 20]), [20, 20]];
    expect(open.length).toBeGreaterThan(64);
    expect(meets(polygon(open), point(10, 10))).toBe(true);
    expect(meets(polygon(open), point(20, 10))).toBe(false); // on the closing edge: not a segment, and not inside
    expect(meets(polygon(open.slice(0, 1).concat([[0, 0], [0, 20], [20, 20]])), point(20, 10))).toBe(false); // small, the same
  });

  it("a line and a polygon feature against it", () => {
    expect(meets(line([0, 45], [90, 45]), literal)).toBe(true);
    expect(meets(line([0, 0], [1, 1]), literal)).toBe(false);
    expect(meets(polygon(square(42, 42, 48, 48)), literal)).toBe(false); // wholly in the hole
    expect(meets(polygon(square(0, 0, 90, 90)), literal)).toBe(true); // contains it all
    expect(meets(polygon(square(43, 58, 47, 62)), literal)).toBe(true); // wholly between hole and ring
  });
});

// --- Against a plain reference, on whole numbers, where the arithmetic is exact ---------------------------------------

type P = number[];
const cross = (a: P, b: P, c: P) => (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
const inBox = (a: P, b: P, c: P) =>
  Math.min(a[0]!, b[0]!) <= c[0]! && c[0]! <= Math.max(a[0]!, b[0]!) && Math.min(a[1]!, b[1]!) <= c[1]! && c[1]! <= Math.max(a[1]!, b[1]!);
const onSeg = (a: P, b: P, c: P) => cross(a, b, c) === 0 && inBox(a, b, c);
const segMeet = (a: P, b: P, c: P, d: P) => {
  const [o1, o2, o3, o4] = [cross(a, b, c), cross(a, b, d), cross(c, d, a), cross(c, d, b)];
  if (Math.sign(o1) * Math.sign(o2) < 0 && Math.sign(o3) * Math.sign(o4) < 0) return true;
  return (o1 === 0 && inBox(a, b, c)) || (o2 === 0 && inBox(a, b, d)) || (o3 === 0 && inBox(c, d, a)) || (o4 === 0 && inBox(c, d, b));
};
/** A GeoJSON geometry as points, line segments and polygons, plainly. */
function plain(g: { type: string; coordinates?: any; geometries?: any[] }) {
  const out = { points: [] as P[], lines: [] as P[][], polygons: [] as P[][][] };
  const add = (x: typeof g) => {
    if (x.type === "Point") out.points.push(x.coordinates);
    else if (x.type === "LineString") out.lines.push(x.coordinates);
    else if (x.type === "Polygon") out.polygons.push(x.coordinates);
    else if (x.type === "MultiPolygon") out.polygons.push(...x.coordinates);
    else for (const m of x.geometries!) add(m);
  };
  add(g);
  return out;
}
const edges = (ring: P[]) => ring.slice(0, -1).map((a, i) => [a, ring[i + 1]!] as const);
/** Crossing-number parity of c against a ring, the closing edge included (an open ring is closed). */
const crossings = (ring: P[], c: P) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[j]!, ring[i]!];
    if (a[1]! > c[1]! !== b[1]! > c[1]! && c[0]! < a[0]! + ((c[1]! - a[1]!) * (b[0]! - a[0]!)) / (b[1]! - a[1]!)) inside = !inside;
  }
  return inside;
};
const inPoly = (rings: P[][], c: P) => crossings(rings[0]!, c) && !rings.slice(1).some((h) => crossings(h, c));
const pointMeetsPlain = (g: ReturnType<typeof plain>, c: P) =>
  g.points.some((q) => q[0] === c[0] && q[1] === c[1]) ||
  g.lines.some((l) => edges(l).some(([a, b]) => onSeg(a, b, c))) ||
  g.polygons.some((rings) => rings.some((r) => edges(r).some(([a, b]) => onSeg(a, b, c))) || inPoly(rings, c));
function meetsPlain(a: ReturnType<typeof plain>, b: ReturnType<typeof plain>) {
  const vertices = (g: ReturnType<typeof plain>) => [...g.points, ...g.lines.flat(), ...g.polygons.flat(2)];
  if (vertices(a).some((c) => pointMeetsPlain(b, c)) || vertices(b).some((c) => pointMeetsPlain(a, c))) return true;
  const segs = (g: ReturnType<typeof plain>) => [...g.lines.flatMap(edges), ...g.polygons.flat().flatMap(edges)];
  const sb = segs(b);
  return segs(a).some(([p, q]) => sb.some(([r, s]) => segMeet(p, q, r, s)));
}

describe("S_INTERSECTS: against a plain reference (seeded, whole numbers)", () => {
  /** A small deterministic generator (mulberry32). */
  const generator = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it("small shapes on a coarse grid: ties everywhere (on edges, vertices, holes, open rings, touching polygons)", () => {
    const rnd = generator(20261210);
    const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    const pt = () => [int(0, 8), int(0, 8)];
    const ring = (close = true) => {
      const r = Array.from({ length: int(3, 7) }, pt);
      return close ? [...r, r[0]!] : r;
    };
    // A literal is validated (its rings are closed); a feature's data is read as it comes, so its outer ring may be open.
    const poly = (feature: boolean) => [ring(!feature || rnd() > 0.1), ...Array.from({ length: int(0, 2) }, () => ring())];
    const shape = (kind: number, feature: boolean): any =>
      kind === 0 ? { type: "Point", coordinates: pt() }
      : kind === 1 ? { type: "LineString", coordinates: Array.from({ length: int(2, 5) }, pt) }
      : kind === 2 ? { type: "Polygon", coordinates: poly(feature) }
      : kind === 3 ? { type: "MultiPolygon", coordinates: Array.from({ length: int(1, 3) }, () => poly(feature)) }
      : { type: "GeometryCollection", geometries: [shape(int(0, 3), feature), shape(int(0, 3), feature)] };
    let meeting = 0;
    const cases = 4000;
    for (let i = 0; i < cases; i++) {
      const [feature, literal] = [shape(int(0, 4), true), shape(int(1, 4), false)];
      const expected = meetsPlain(plain(feature), plain(literal));
      if (expected) meeting++;
      if (meets(feature, literal) !== expected) throw new Error(`differs: ${JSON.stringify(feature)} vs ${JSON.stringify(literal)}`);
    }
    expect(meeting).toBeGreaterThan(cases / 4); // both answers are well represented
    expect(meeting).toBeLessThan(cases - cases / 10);
  });

  it("large rings (the index is used): vertices, edge middles, anywhere, lines and polygons", () => {
    const rnd = generator(7);
    const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    let meeting = 0;
    let total = 0;
    for (let k = 0; k < 150; k++) {
      const polys = Array.from({ length: int(1, 3) }, () => {
        const [cx, cy, r] = [int(25, 65), int(25, 65), int(8, 20)];
        const rings = [roundRing(cx, cy, r, int(70, 200))];
        if (rnd() < 0.6) rings.push(roundRing(cx, cy, Math.floor(r / 3), int(8, 80)));
        return rings;
      });
      const literal = { type: "MultiPolygon", coordinates: polys };
      const expectedFor = (f: any) => meetsPlain(plain(f), plain(literal));
      const flat = polys.flat(2);
      for (let j = 0; j < 20; j++) {
        const roll = rnd();
        const [a, b] = [flat[int(0, flat.length - 1)]!, flat[int(0, flat.length - 1)]!];
        const f: any =
          roll < 0.4 ? { type: "Point", coordinates: [int(0, 90), int(0, 90)] }
          : roll < 0.6 ? { type: "Point", coordinates: a }
          : roll < 0.75 ? { type: "Point", coordinates: [(a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2] }
          : roll < 0.9 ? { type: "LineString", coordinates: [[int(0, 90), int(0, 90)], [int(0, 90), int(0, 90)]] }
          : { type: "Polygon", coordinates: [roundRing(int(10, 75), int(10, 75), int(1, 10), int(4, 12))] };
        const expected = expectedFor(f);
        total++;
        if (expected) meeting++;
        if (meets(f, literal) !== expected) throw new Error(`differs: ${JSON.stringify(f)} vs ${JSON.stringify(literal)}`);
      }
    }
    expect(meeting).toBeGreaterThan(total / 5);
    expect(meeting).toBeLessThan(total - total / 5);
  });
});
