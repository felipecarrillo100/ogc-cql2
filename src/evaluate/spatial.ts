/**
 * S_INTERSECTS, in memory: planar, in the coordinates as given (CRS84 for CQL2), boundaries included, as Simple
 * Features and GEOS define it. Heights are ignored (2D). Internal to the package.
 *
 * Two geometries intersect when a point of one lies on or in the other, when two of their segments meet (touching or
 * overlapping included), or when a part of one lies inside a polygon of the other without its boundary crossing
 * (containment). Orientation is decided exactly (`orient2d`), so a point on an edge is on it.
 *
 * A filter's literal is tested against many features, so it is prepared once: each polygon keeps its own bounding box,
 * and a large ring an index of its edges by horizontal band, so a point looks only at the edges at its own height
 * instead of at every edge of the literal. The decisions are those of the plain scan over all segments and polygons.
 */
import type { SpatialLiteral } from "../core/types.js";
import { orient2d } from "./orient2d.js";

type XY = readonly [number, number];
type Segment = readonly [XY, XY];
/** [minX, minY, maxX, maxY] */
type Box = [number, number, number, number];

/**
 * A ring's edges by horizontal band: a point can lie on, or be crossed by, only the edges whose height range holds its
 * own, and those are listed in its band (an edge is listed in every band its height range touches).
 */
interface RingIndex {
  readonly ring: XY[];
  readonly box: Box;
  /** Bands per unit of height. */
  readonly scale: number;
  /** Edge numbers by band; edge e runs from ring[e] to ring[(e + 1) % ring.length]. */
  readonly bands: Int32Array[];
}

/** A geometry taken apart: its points, its segments (lines and rings), its polygons (rings), its bounding box. */
interface Parts {
  readonly points: XY[];
  /** Every segment: the lines' and the rings'. */
  readonly segments: Segment[];
  /** The lines' segments alone. */
  readonly lineSegments: Segment[];
  /** Each polygon's rings: the outer one, then the holes. */
  readonly polygons: XY[][][];
  /** Each polygon's bounding box and ring segments, and (made when first needed) its rings' indexes, null if small. */
  readonly polygonBoxes: Box[];
  readonly polygonSegments: Segment[][];
  readonly polygonIndexes: (RingIndex[] | null | undefined)[];
  /** A vertex of each line and polygon, for the containment test. */
  readonly anchors: XY[];
  /** The whole geometry's bounding box; undefined when empty. */
  box?: Box;
}

const empty = (): Parts => ({
  points: [],
  segments: [],
  lineSegments: [],
  polygons: [],
  polygonBoxes: [],
  polygonSegments: [],
  polygonIndexes: [],
  anchors: [],
});

/** A position as [x, y]; undefined if it isn't one (data is read as it comes, unvalidated). */
function xy(p: unknown): XY | undefined {
  if (!Array.isArray(p) || p.length < 2) return undefined;
  const [x, y] = p as unknown[];
  return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y) ? [x, y] : undefined;
}

function grow(parts: Parts, p: XY): void {
  const b = parts.box;
  if (!b) parts.box = [p[0], p[1], p[0], p[1]];
  else {
    if (p[0] < b[0]) b[0] = p[0];
    if (p[1] < b[1]) b[1] = p[1];
    if (p[0] > b[2]) b[2] = p[0];
    if (p[1] > b[3]) b[3] = p[1];
  }
}

/** A list of positions, or undefined if any isn't one. */
function line(x: unknown, parts: Parts): XY[] | undefined {
  if (!Array.isArray(x)) return undefined;
  const out: XY[] = [];
  for (const p of x) {
    const q = xy(p);
    if (!q) return undefined;
    out.push(q);
    grow(parts, q);
  }
  return out;
}

function addLine(ps: XY[], parts: Parts): void {
  if (ps.length === 0) return;
  if (ps.length === 1) parts.points.push(ps[0]!);
  for (let i = 0; i + 1 < ps.length; i++) {
    const segment: Segment = [ps[i]!, ps[i + 1]!];
    parts.segments.push(segment);
    parts.lineSegments.push(segment);
  }
  parts.anchors.push(ps[0]!);
}

function addPolygon(x: unknown, parts: Parts): boolean {
  if (!Array.isArray(x)) return false;
  const rings: XY[][] = [];
  const segments: Segment[] = [];
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of x) {
    const ring = line(r, parts);
    if (!ring) return false;
    if (ring.length === 0) continue;
    rings.push(ring);
    for (let i = 0; i + 1 < ring.length; i++) {
      const segment: Segment = [ring[i]!, ring[i + 1]!];
      parts.segments.push(segment);
      segments.push(segment);
    }
    for (const q of ring) {
      if (q[0] < box[0]) box[0] = q[0];
      if (q[1] < box[1]) box[1] = q[1];
      if (q[0] > box[2]) box[2] = q[0];
      if (q[1] > box[3]) box[3] = q[1];
    }
  }
  if (rings.length === 0) return true;
  parts.polygons.push(rings);
  parts.polygonBoxes.push(box);
  parts.polygonSegments.push(segments);
  parts.anchors.push(rings[0]![0]!);
  return true;
}

/** Adds a GeoJSON geometry; false if it isn't one. */
function add(g: unknown, parts: Parts, depth = 0): boolean {
  if (typeof g !== "object" || g === null) return false;
  const { type, coordinates: c } = g as { type?: unknown; coordinates?: unknown };
  switch (type) {
    case "Point": {
      if (Array.isArray(c) && c.length === 0) return true; // an empty Point, as GDAL writes it
      const p = xy(c);
      if (!p) return false;
      parts.points.push(p);
      grow(parts, p);
      return true;
    }
    case "MultiPoint": {
      const ps = line(c, parts);
      if (!ps) return false;
      parts.points.push(...ps);
      return true;
    }
    case "LineString": {
      const ps = line(c, parts);
      if (!ps) return false;
      addLine(ps, parts);
      return true;
    }
    case "MultiLineString":
      if (!Array.isArray(c)) return false;
      for (const l of c) {
        const ps = line(l, parts);
        if (!ps) return false;
        addLine(ps, parts);
      }
      return true;
    case "Polygon":
      return addPolygon(c, parts);
    case "MultiPolygon":
      return Array.isArray(c) && c.every((polygon) => addPolygon(polygon, parts));
    case "GeometryCollection": {
      const members = (g as { geometries?: unknown }).geometries;
      return depth < 8 && Array.isArray(members) && members.every((m) => add(m, parts, depth + 1));
    }
    default:
      return false;
  }
}

const cache = new WeakMap<object, Parts | null>();

/** A feature's geometry taken apart, once per geometry object; undefined if it isn't a GeoJSON geometry. */
export function geometryParts(g: unknown): Parts | undefined {
  if (typeof g !== "object" || g === null) return undefined;
  const cached = cache.get(g);
  if (cached !== undefined) return cached ?? undefined;
  const parts = empty();
  const ok = add(g, parts);
  cache.set(g, ok ? parts : null);
  return ok ? parts : undefined;
}

/** A filter's literal taken apart: a box is a polygon, across the antimeridian (west > east) two. */
export function literalParts(x: SpatialLiteral): Parts {
  const parts = empty();
  if ("bbox" in x && !("type" in x)) {
    const b = x.bbox;
    const [west, south, east, north] = b.length === 4 ? b : [b[0], b[1], b[3], b[4]];
    const boxes = west > east ? [[west, 180], [-180, east]] : [[west, east]];
    for (const [w, e] of boxes) {
      addPolygon([[[w, south], [e, south], [e, north], [w, north], [w, south]]], parts);
    }
    return parts;
  }
  add(x, parts);
  return parts;
}

// --- The tests ------------------------------------------------------------------------------------------------------

/** c on the segment a–b, given that a, b and c are collinear. */
const within = (a: XY, b: XY, c: XY): boolean =>
  Math.min(a[0], b[0]) <= c[0] && c[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= c[1] && c[1] <= Math.max(a[1], b[1]);

const orient = (a: XY, b: XY, c: XY): number => orient2d(a[0], a[1], b[0], b[1], c[0], c[1]);

/** Whether segments a–b and c–d share a point, endpoints and collinear overlaps included. */
function segmentsMeet(a: XY, b: XY, c: XY, d: XY): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return true;
  return (o1 === 0 && within(a, b, c)) || (o2 === 0 && within(a, b, d)) || (o3 === 0 && within(c, d, a)) || (o4 === 0 && within(c, d, b));
}

/** Whether p lies on the segment a–b (the box test first: it rejects nearly every segment). */
const onSegment = (a: XY, b: XY, p: XY): boolean => within(a, b, p) && orient(a, b, p) === 0;

const outside = (b: Box, p: XY): boolean => p[0] < b[0] || p[0] > b[2] || p[1] < b[1] || p[1] > b[3];

/** Whether p is strictly inside a ring (crossing number; p known not to be on it). */
function insideRing(ring: XY[], p: XY): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]!;
    const b = ring[i]!;
    // robust-predicates' sign: orient < 0 when p is to the left of a→b.
    if (a[1] <= p[1] && p[1] < b[1] && orient(a, b, p) < 0) inside = !inside;
    else if (b[1] <= p[1] && p[1] < a[1] && orient(a, b, p) > 0) inside = !inside;
  }
  return inside;
}

/**
 * Whether p lies inside a polygon: inside the outer ring and in no hole. A point on a ring is found before, among the
 * segments (every ring's edges are segments of the geometry).
 */
function inPolygon(rings: XY[][], p: XY): boolean {
  if (!insideRing(rings[0]!, p)) return false;
  for (let h = 1; h < rings.length; h++) if (insideRing(rings[h]!, p)) return false;
  return true;
}

/** Polygons with fewer ring vertices than this are scanned whole: an index would cost more than it saves. */
const INDEX_FROM = 64;

function indexRing(ring: XY[]): RingIndex {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const q of ring) {
    if (q[0] < box[0]) box[0] = q[0];
    if (q[1] < box[1]) box[1] = q[1];
    if (q[0] > box[2]) box[2] = q[0];
    if (q[1] > box[3]) box[3] = q[1];
  }
  const count = Math.max(1, Math.round(Math.sqrt(ring.length)));
  const scale = box[3] > box[1] ? count / (box[3] - box[1]) : 0;
  const bandOf = (y: number) => Math.min(count - 1, Math.max(0, Math.floor((y - box[1]) * scale)));
  const lists: number[][] = Array.from({ length: count }, () => []);
  // A closed ring has ring.length - 1 edges; an open one is closed by one more, as `insideRing` does.
  const closed = ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1];
  for (let e = 0; e < (closed ? ring.length - 1 : ring.length); e++) {
    const a = ring[e]!;
    const b = ring[(e + 1) % ring.length]!;
    const last = bandOf(Math.max(a[1], b[1]));
    for (let k = bandOf(Math.min(a[1], b[1])); k <= last; k++) lists[k]!.push(e);
  }
  return { ring, box, scale, bands: lists.map((l) => Int32Array.from(l)) };
}

const ON = 2;
const IN = 1;

/** Where p is to a ring, by its index: ON it (a segment of the ring, as in the geometry), IN it, or neither (0). */
function ringHit(r: RingIndex, p: XY): number {
  if (outside(r.box, p)) return 0;
  const ring = r.ring;
  const count = r.bands.length;
  const band = r.bands[Math.min(count - 1, Math.max(0, Math.floor((p[1] - r.box[1]) * r.scale)))]!;
  let inside = false;
  for (let t = 0; t < band.length; t++) {
    const e = band[t]!;
    const a = ring[e]!;
    const b = ring[(e + 1) % ring.length]!;
    if (e < ring.length - 1 && onSegment(a, b, p)) return ON; // (a closing edge added for an open ring isn't a segment)
    if (a[1] <= p[1] && p[1] < b[1] && orient(a, b, p) < 0) inside = !inside;
    else if (b[1] <= p[1] && p[1] < a[1] && orient(a, b, p) > 0) inside = !inside;
  }
  return inside ? IN : 0;
}

/** Whether p lies on or in the polygon i of g, p known to be within its box. */
function polygonMeets(g: Parts, i: number, p: XY): boolean {
  const rings = g.polygons[i]!;
  let indexes = g.polygonIndexes[i];
  if (indexes === undefined) {
    let vertices = 0;
    for (const ring of rings) vertices += ring.length;
    indexes = g.polygonIndexes[i] = vertices < INDEX_FROM ? null : rings.map(indexRing);
  }
  if (indexes === null) {
    for (const [a, b] of g.polygonSegments[i]!) if (onSegment(a, b, p)) return true;
    return inPolygon(rings, p);
  }
  let inOuter = false;
  let inHole = false;
  for (let k = 0; k < indexes.length; k++) {
    const hit = ringHit(indexes[k]!, p);
    if (hit === ON) return true;
    if (hit === IN) {
      if (k === 0) inOuter = true;
      else inHole = true;
    }
  }
  return inOuter && !inHole;
}

/** Whether a point lies on or in a geometry. */
function pointMeets(p: XY, g: Parts): boolean {
  for (const q of g.points) if (q[0] === p[0] && q[1] === p[1]) return true;
  for (const [a, b] of g.lineSegments) if (onSegment(a, b, p)) return true;
  for (let i = 0; i < g.polygons.length; i++) if (!outside(g.polygonBoxes[i]!, p) && polygonMeets(g, i, p)) return true;
  return false;
}

/** Whether a point lies in a polygon of g (boundaries are the segments' business: already tested). */
function inAPolygon(g: Parts, p: XY): boolean {
  for (let i = 0; i < g.polygons.length; i++) if (!outside(g.polygonBoxes[i]!, p) && inPolygon(g.polygons[i]!, p)) return true;
  return false;
}

/** S_INTERSECTS(a, b): do the two geometries share at least one point? */
export function intersects(a: Parts, b: Parts): boolean {
  const x = a.box;
  const y = b.box;
  if (!x || !y || x[2] < y[0] || y[2] < x[0] || x[3] < y[1] || y[3] < x[1]) return false;
  for (const p of a.points) if (pointMeets(p, b)) return true;
  for (const p of b.points) if (pointMeets(p, a)) return true;
  for (const [p, q] of a.segments) {
    // Skip segments whose box misses the other geometry's box.
    if (Math.max(p[0], q[0]) < y[0] || Math.min(p[0], q[0]) > y[2] || Math.max(p[1], q[1]) < y[1] || Math.min(p[1], q[1]) > y[3]) continue;
    for (const [r, s] of b.lineSegments) if (segmentsMeet(p, q, r, s)) return true;
    const segmentBox: Box = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])];
    for (let i = 0; i < b.polygons.length; i++) {
      const pb = b.polygonBoxes[i]!;
      if (segmentBox[2] < pb[0] || segmentBox[0] > pb[2] || segmentBox[3] < pb[1] || segmentBox[1] > pb[3]) continue;
      for (const [r, s] of b.polygonSegments[i]!) if (segmentsMeet(p, q, r, s)) return true;
    }
  }
  // No boundaries meet: a line or polygon of one is then wholly inside or wholly outside each polygon of the other.
  for (const p of a.anchors) if (inAPolygon(b, p)) return true;
  for (const p of b.anchors) if (inAPolygon(a, p)) return true;
  return false;
}
