/**
 * Generated cases for the geometry literals of CQL2-text, read and written (`wkt.test.ts`): filter texts holding every
 * kind of literal, well-formed and not; numbers alone; geometries to write. Deterministic: a seed gives the same
 * cases on every run.
 */

/** Pseudo-random numbers in [0, 1) from a seed (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Equal, with `Object.is` on every leaf (so −0 and NaN count) and the same keys in the same order. */
export function same(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return Object.is(a, b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** What a call gives: its value, or everything observable about what it threw. */
export function outcome(call: () => unknown): unknown {
  try {
    return { value: call() };
  } catch (error) {
    const e = error as { name?: unknown; code?: unknown; message?: unknown; path?: unknown; details?: unknown };
    return { error: { name: e.name, code: e.code, message: e.message, path: e.path, details: e.details } };
  }
}

// The grammar's white space, the plain kinds most often; "" where none is needed.
const SPACES = [" ", " ", " ", " ", "", "  ", "\t", "\n", "\r\n", " \n ", "\u00A0", "\u2003", "\v", "\f"];
const TYPES = ["POINT", "LINESTRING", "POLYGON", "MULTIPOINT", "MULTILINESTRING", "MULTIPOLYGON"] as const;

/** Numbers at the edges of each reading rule, and things that aren't numbers. */
export const AWKWARD_NUMBERS = [
  "0", "-0", "+0", "0.0", "-0.0", "0e0", "-0E5", "00012", "1.", ".5", "-.5", "+.5", "1e5", "1E5", "1e+5", "1E-5", "1e22", "1e23", "1e-22", "1e-23",
  "9007199254740992", "9007199254740993", "9007199254740991", "900719925474099.3", "123456789012345", "1234567890123456", "12345678901234567",
  "0.1", "0.2", "0.3", "1e400", "-1e400", "1e-400", "5e-324", "2.5e-324", "4.9406564584124654e-324", "1.7976931348623157e308", "1.7976931348623159e308",
  "2.2250738585072011e-308", "2.2250738585072012e-308", "0.000001", "1e-7", "123456789012345e-15", "123456789012345e7", "123456789012345e8",
  "1e", "1e+", ".", "-", "+", "1..2", "1.2.3", "1e5.5", "1-2", "1+2", "--1", "+-1", "1_0", "0x10", "Infinity", "NaN", "1,5", "١", "1e99999", "1e-99999", "1e000005",
  "0.30000000000000004", "8.2", "46.8093489", "-174.71493244171143", "206289291381835.94", "1.50000000000000000000", "0.00000000000000000000001",
  "123456789012345678901", "12345678901234567890", "1234567890123456789012345", "0.1234567890123456789012345",
];

const WRITTEN_NUMBERS = [0, -0, 1, -1, 0.5, 1e21, 1e-7, 1.5e-10, 123456789.123456789, 0.1 + 0.2, 1e300, 5e-324, 9007199254740993, -174.71493244171143, 2 ** 53, 1 / 3];

export function generator(seed: number) {
  const random = seeded(seed);
  const int = (n: number) => Math.floor(random() * n);
  const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)]!;
  const chance = (p: number) => random() < p;
  const space = (required = false): string => {
    if (chance(0.85)) return required ? " " : pick(["", " ", ""]);
    const s = pick(SPACES);
    return required && s === "" ? " " : s;
  };
  const digits = (n: number) => Array.from({ length: n }, () => int(10)).join("");
  const number = (): string => {
    const r = random();
    if (r < 0.12) return pick(AWKWARD_NUMBERS);
    const sign = chance(0.3) ? "-" : chance(0.05) ? "+" : "";
    if (r < 0.5) return `${sign}${int(360)}.${digits(1 + int(8))}`; // a coordinate as data has them
    if (r < 0.6) return `${sign}${int(100000)}`;
    if (r < 0.75) return `${sign}${digits(1 + int(4))}.${digits(1 + int(18))}`; // up to 22 digits
    if (r < 0.85) return `${sign}${digits(1 + int(17))}`;
    if (r < 0.9) return `${sign}${chance(0.5) ? digits(1 + int(3)) : ""}.${digits(1 + int(6))}`;
    return `${sign}${int(10)}${chance(0.7) ? `.${digits(int(17))}` : ""}${pick(["e", "E"])}${pick(["", "+", "-"])}${int(chance(0.9) ? 30 : 400)}`;
  };
  const position = (dimension: number): string => {
    const n = chance(0.03) ? pick([1, 4, 0]) : dimension;
    return Array.from({ length: n }, number).join(chance(0.95) ? " " : space(true));
  };
  const list = (item: () => string, count: number) => `(${Array.from({ length: count }, () => space() + item() + space()).join(",")})`;
  const size = (min: number) => (chance(0.05) ? int(min) : min + int(5)); // sometimes fewer than the grammar asks
  const keyword = (word: string) => (chance(0.8) ? word : chance(0.5) ? word.toLowerCase() : [...word].map((c) => (chance(0.5) ? c.toLowerCase() : c)).join(""));
  const zTag = (dimension: number) => (dimension === 3 ? pick([" Z", " Z ", " z", "", "Z", " Z\n"]) : chance(0.03) ? " Z" : chance(0.01) ? " M" : "");
  const geometryText = (type: string, dimension: number): string => {
    const d = () => (chance(0.02) ? 5 - dimension : dimension);
    const points = (min: number) => (chance(0.01) ? "EMPTY" : list(() => position(d()), size(min)));
    const polygon = () => list(() => points(4), 1 + int(2));
    switch (type) {
      case "POINT": return chance(0.02) ? "EMPTY" : `(${space()}${position(d())}${space()})`;
      case "LINESTRING": return points(2);
      case "POLYGON": return polygon();
      case "MULTIPOINT": return list(() => (chance(0.05) ? position(d()) : `(${space()}${position(d())}${space()})`), 1 + int(3));
      case "MULTILINESTRING": return list(() => points(2), 1 + int(3));
      default: return list(polygon, 1 + int(2));
    }
  };
  const geometry = (): string => {
    const type = pick(TYPES);
    const dimension = chance(0.25) ? 3 : 2;
    return `${keyword(type)}${zTag(dimension)}${space()}${geometryText(type, dimension)}`;
  };
  const literal = (): string => {
    const r = random();
    if (r < 0.7) return geometry();
    if (r < 0.85) {
      const n = chance(0.85) ? pick([4, 6]) : int(8);
      return `${keyword("BBOX")}${chance(0.02) ? " Z" : ""}${space()}(${Array.from({ length: n }, () => space() + number() + space()).join(",")})`;
    }
    const members = Array.from({ length: 1 + int(4) }, () => space() + (chance(0.04) ? literal() : geometry()) + space()); // sometimes a collection inside
    return `${keyword("GEOMETRYCOLLECTION")}${chance(0.1) ? " Z" : ""}${space()}(${members.join(",")})`;
  };
  const ALPHABET = "() ,.-+eE0123456789zZ\t\n'\"POINTLYGMBX_%";
  const damage = (text: string): string => {
    let s = text;
    for (let k = 1 + int(2); k > 0 && s.length > 0; k--) {
      const i = int(s.length);
      const r = random();
      if (r < 0.4) s = s.slice(0, i) + s.slice(i + 1);
      else if (r < 0.8) s = s.slice(0, i) + pick([...ALPHABET]) + s.slice(i);
      else s = s.slice(0, i) + pick([...ALPHABET]) + s.slice(i + 1);
    }
    return s;
  };
  // After the literal: nothing, more of the filter, or what the tokenizer refuses (an unclosed string, a stray character).
  const AFTER = ["", "", "", "", " AND x = 1", " AND x = 'abc", " ?", " OR", ")", ' AND "a b" = 1', " AND NOT S_WITHIN(g, POINT(1 2))", " AND y = POINT(1)"];

  return {
    /** A filter text holding one or two literals; about a third are then damaged by one or two random edits. */
    filterText(): string {
      const r = random();
      let s: string;
      if (r < 0.7) s = `S_INTERSECTS(geometry,${space()}${literal()})`;
      else if (r < 0.8) s = `S_WITHIN(${literal()},${space()}${literal()})`;
      else if (r < 0.85) s = literal();
      else if (r < 0.9) s = `x = ${literal()}`;
      else if (r < 0.95) s = `f(${literal()}, (${literal()}))`;
      else s = `NOT S_DISJOINT(${literal()}, geom) AND S_TOUCHES(geom, ${literal()})`;
      s += pick(AFTER);
      return chance(0.35) ? damage(s) : s;
    },
    /** A point of two generated numbers. */
    numberText: (): string => `S_INTERSECTS(g, POINT(${number()} ${number()}))`,
    /** A geometry to write: every type, positions of 2 or 3 numbers, sometimes mixed, wrong or missing, any number. */
    geometry(allowCollection = true): Record<string, unknown> {
      const fixed = chance(0.25) ? 3 : 2;
      const mixed = chance(0.1);
      const value = () => (chance(0.02) ? pick([NaN, Infinity, -Infinity]) : chance(0.3) ? pick(WRITTEN_NUMBERS) : chance(0.5) ? Math.round((random() * 360 - 180) * 1e7) / 1e7 : random() * 360 - 180);
      const p = () => Array.from({ length: chance(0.03) ? pick([0, 1, 4]) : mixed && chance(0.3) ? 5 - fixed : fixed }, value);
      const arrayOf = <T>(item: () => T, min: number): T[] => Array.from({ length: chance(0.08) ? 0 : min + int(4) }, item);
      const r = random();
      if (r < 0.15) return { type: "Point", coordinates: p() };
      if (r < 0.3) return { type: "LineString", coordinates: arrayOf(p, 2) };
      if (r < 0.5) return { type: "Polygon", coordinates: arrayOf(() => arrayOf(p, 4), 1) };
      if (r < 0.62) return { type: "MultiPoint", coordinates: arrayOf(p, 1) };
      if (r < 0.75) return { type: "MultiLineString", coordinates: arrayOf(() => arrayOf(p, 2), 1) };
      if (r < 0.92 || !allowCollection) return { type: "MultiPolygon", coordinates: arrayOf(() => arrayOf(() => arrayOf(p, 4), 1), 1) };
      return { type: "GeometryCollection", geometries: arrayOf(() => this.geometry(chance(0.2)), 1) };
    },
  };
}
