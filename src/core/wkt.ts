/**
 * Geometries as Well-Known Text, as CQL2-text writes them (OGC 21-065r2's BNF, the WKT of Simple Features): `POINT Z`
 * when the positions have heights, MULTIPOINT's points each in parentheses, numbers as JavaScript writes them (which
 * read back exactly). Shared by `ogc-cql2/text` and the `sqlite` dialect's SpatiaLite literals. Internal to the package.
 */
import type { Geometry, Position } from "./types.js";

/** A number as WKT and CQL2-text write it: `1E-7`, not `1e-7`. */
export const wktNumber = (x: number): string => String(x).replace("e", "E");

/**
 * A position's numbers, a space between them. Numbers are joined by the engine, which writes each as `String()` does
 * without a call per number: a large geometry is written 1.3 to 1.8 times faster. A number's text has at most one
 * `e`, so every `e` of the result is an exponent's. A position holding anything else is written piece by piece.
 */
function position(p: Position): string {
  const values: readonly unknown[] = p;
  for (let k = 0; k < values.length; k++) if (typeof values[k] !== "number") return p.map(wktNumber).join(" ");
  const text = p.join(" ");
  return text.includes("e") ? text.replaceAll("e", "E") : text;
}
const sequence = (ps: readonly Position[]): string => `(${ps.map(position).join(", ")})`;

const notGeometry = (g: { readonly type?: unknown }): never => {
  throw new TypeError(`Not a geometry: ${String(g.type)}`);
};

/** The first position of a geometry (not a collection), to decide its `Z`; none in an empty one. */
function firstPosition(g: Exclude<Geometry, { type: "GeometryCollection" }>): Position | undefined {
  switch (g.type) {
    case "Point":
      return g.coordinates;
    case "LineString":
    case "MultiPoint":
      return g.coordinates[0];
    case "Polygon":
    case "MultiLineString":
      for (const part of g.coordinates) if (part.length > 0) return part[0];
      return undefined;
    case "MultiPolygon":
      for (const polygon of g.coordinates) for (const ring of polygon) if (ring.length > 0) return ring[0];
      return undefined;
    default:
      return notGeometry(g);
  }
}

/** Positions of different lengths in a geometry (not a collection's members): CQL2-text can't write it (`Z` or not). */
export function mixedDimensions(g: Geometry): boolean {
  let first = -1;
  const differ = (ps: readonly Position[]): boolean => {
    for (const p of ps) {
      if (first === -1) first = p.length;
      else if (p.length !== first) return true;
    }
    return false;
  };
  switch (g.type) {
    case "Point":
    case "GeometryCollection":
      return false;
    case "LineString":
    case "MultiPoint":
      return differ(g.coordinates);
    case "Polygon":
    case "MultiLineString":
      return g.coordinates.some(differ);
    case "MultiPolygon":
      return g.coordinates.some((polygon) => polygon.some(differ));
    default:
      return notGeometry(g);
  }
}

/** A geometry as WKT. */
export function wkt(g: Geometry): string {
  if (g.type === "GeometryCollection") return `GEOMETRYCOLLECTION(${g.geometries.map(wkt).join(", ")})`;
  const z = firstPosition(g)?.length === 3 ? " Z" : "";
  switch (g.type) {
    case "Point":
      return `POINT${z}(${position(g.coordinates)})`;
    case "LineString":
      return `LINESTRING${z}${sequence(g.coordinates)}`;
    case "Polygon":
      return `POLYGON${z}(${g.coordinates.map(sequence).join(", ")})`;
    case "MultiPoint":
      // The grammar's `multiPointText`: each point in its own parentheses.
      return `MULTIPOINT${z}(${g.coordinates.map((p) => `(${position(p)})`).join(", ")})`;
    case "MultiLineString":
      return `MULTILINESTRING${z}(${g.coordinates.map(sequence).join(", ")})`;
    case "MultiPolygon":
      return `MULTIPOLYGON${z}(${g.coordinates.map((polygon) => `(${polygon.map(sequence).join(", ")})`).join(", ")})`;
  }
}
