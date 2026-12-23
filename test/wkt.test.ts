/**
 * Geometry literals read in place (`src/parse/spatial.ts`) give exactly what the reader gives through its tokens: the
 * same value, to the bit of every number, or the same refusal at the same position. Compared on the texts `toText`
 * writes for the test filters, the standard's example texts, and generated texts and numbers (`wkt-cases.ts`).
 *
 * And geometries are written (`src/core/wkt.ts`) exactly as a plain writer, kept here, writes them.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Cql2Filter } from "ogc-cql2";
import { textProblem, toText } from "ogc-cql2/text";
import { mixedDimensions, wkt } from "../src/core/wkt.ts";
import { readText } from "../src/parse/read.ts";
import { scanSpatial } from "../src/parse/spatial.ts";
import { generateArithmeticFilters, generateArrayFilters, generateFilters, generatePropertyFilters } from "./corpus.ts";
import { FILTERS, LITERAL_FIRST, PAIR_FILTERS, RELATION_FILTERS } from "./spatial-cases.ts";
import { generator, outcome, same } from "./wkt-cases.ts";

/** The texts read differently in place and through the tokens: none, when all is well. */
function readDifferently(texts: readonly string[]): string[] {
  const different: string[] = [];
  for (const text of texts) {
    const inPlace = outcome(() => readText(text));
    const tokens = outcome(() => readText(text, false));
    if (!same(inPlace, tokens)) different.push(`${JSON.stringify(text)}: in place ${JSON.stringify(inPlace)}, through tokens ${JSON.stringify(tokens)}`);
  }
  return different.slice(0, 5);
}

/** The literal after `keyword` in `text`, read in place: its value, or "tokens" when it is left to the tokens. */
function inPlace(text: string, keyword = "POINT"): unknown {
  const literal = scanSpatial(text, text.indexOf(keyword) + keyword.length, keyword);
  return literal ? literal.value : "tokens";
}
const pointOf = (number: string) => inPlace(`POINT(${number} 0)`) as { coordinates: number[] } | "tokens";

describe("a geometry literal read in place is the one read through the tokens", () => {
  it("the texts toText writes for the test filters", () => {
    const names = ["s", "date", "In", "eo:cloud_cover", "a\u1680"];
    const filters = [
      ...generateFilters(names), ...generatePropertyFilters(names), ...generateArithmeticFilters(names), ...generateArrayFilters(["tags", "In", "eo:ids"]),
      ...FILTERS, ...RELATION_FILTERS, ...LITERAL_FIRST, ...PAIR_FILTERS,
    ];
    const texts = filters.filter((filter) => !textProblem(filter)).map((filter) => toText(filter));
    expect(texts.length).toBeGreaterThan(16000);
    expect(readDifferently(texts)).toEqual([]);
  });

  it("the standard's example texts", () => {
    const dir = new URL("./fixtures/ogc/examples/text/", import.meta.url);
    const texts = readdirSync(dir).filter((name) => name.endsWith(".txt")).map((name) => readFileSync(new URL(name, dir), "utf8"));
    expect(texts.length).toBe(120);
    expect(readDifferently([...texts, ...texts.map((text) => text.trim())])).toEqual([]);
  });

  it("20,000 generated texts: every literal, the grammar's whole white space, wrong counts, EMPTY, text after it, a third damaged", () => {
    const cases = generator(1);
    const texts = Array.from({ length: 20000 }, () => cases.filterText());
    const accepted = texts.filter((text) => "value" in (outcome(() => readText(text)) as object)).length;
    expect(accepted).toBeGreaterThan(3000); // both kinds are well represented
    expect(texts.length - accepted).toBeGreaterThan(10000);
    expect(readDifferently(texts)).toEqual([]);
  });

  it("20,000 points of generated numbers: 1 to 25 digits, exponents, 2^53 and its neighbours, subnormals, overflow", () => {
    const cases = generator(2);
    const texts = Array.from({ length: 20000 }, () => cases.numberText());
    expect(texts.filter((text) => inPlace(text) !== "tokens").length).toBeGreaterThan(15000); // read in place, not left to the tokens
    expect(readDifferently(texts)).toEqual([]);
  });
});

describe("what is read in place", () => {
  it("each literal in the plain shape, as GeoJSON", () => {
    expect(inPlace("POINT(1 2)")).toEqual({ type: "Point", coordinates: [1, 2] });
    expect(inPlace("POINT Z (1 2 3)")).toEqual({ type: "Point", coordinates: [1, 2, 3] });
    expect(inPlace("LINESTRING(0 0,1 1)", "LINESTRING")).toEqual({ type: "LineString", coordinates: [[0, 0], [1, 1]] });
    expect(inPlace("POLYGON((0 0, 1 0, 1 1, 0 0), (0 0, 1 0, 1 1, 0 0))", "POLYGON")).toEqual({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]], [[0, 0], [1, 0], [1, 1], [0, 0]]] });
    expect(inPlace("MULTIPOINT((1 2), (3 4))", "MULTIPOINT")).toEqual({ type: "MultiPoint", coordinates: [[1, 2], [3, 4]] });
    expect(inPlace("MULTILINESTRING((0 0, 1 1), (2 2, 3 3))", "MULTILINESTRING")).toEqual({ type: "MultiLineString", coordinates: [[[0, 0], [1, 1]], [[2, 2], [3, 3]]] });
    expect(inPlace("MULTIPOLYGON(((0 0, 1 0, 1 1, 0 0)))", "MULTIPOLYGON")).toEqual({ type: "MultiPolygon", coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]]] });
    expect(inPlace("GEOMETRYCOLLECTION(point(1 2), LINESTRING Z(0 0 0, 1 1 1))", "GEOMETRYCOLLECTION")).toEqual({
      type: "GeometryCollection",
      geometries: [{ type: "Point", coordinates: [1, 2] }, { type: "LineString", coordinates: [[0, 0, 0], [1, 1, 1]] }],
    });
    expect(inPlace("BBOX(1, 2,3 ,4)", "BBOX")).toEqual({ bbox: [1, 2, 3, 4] });
    expect(inPlace("BBOX(1,2,3,4,5,6)", "BBOX")).toEqual({ bbox: [1, 2, 3, 4, 5, 6] });
  });

  it("space, tab, LF and CR between the parts; where it ends", () => {
    expect(inPlace("POINT \t(\r\n1\n2 )")).toEqual({ type: "Point", coordinates: [1, 2] });
    expect(scanSpatial("POINT(1 2) AND x = 1", 5, "POINT")?.end).toBe(11); // the space after it included
  });

  it("left to the tokens, never refused here: whatever isn't in the plain shape, well-formed or not", () => {
    for (const text of [
      "POINT EMPTY", "POINT(1)", "POINT(1 2 3 4)", "POINT(1, 2)", "POINT(- 1 2)", "POINT(1-2 3)", "POINT(1 2", "POINT 1 2", "POINT(1 2x)", "POINT(1e 2)", "POINT(. 2)",
      "POINT\u00A0(1 2)", "POINT(1\u20032)", "POINT(1\v2)", "POINT Zx(1 2 3)", "POINT M(1 2 3)",
    ]) {
      expect(inPlace(text), text).toBe("tokens");
    }
    expect(inPlace("LINESTRING(1 2)", "LINESTRING")).toBe("tokens"); // at least 2 points
    expect(inPlace("POLYGON((0 0, 1 0, 0 0))", "POLYGON")).toBe("tokens"); // at least 4
    expect(inPlace("MULTIPOINT(1 2, 3 4)", "MULTIPOINT")).toBe("tokens"); // each point in parentheses
    expect(inPlace("BBOX(1, 2, 3)", "BBOX")).toBe("tokens");
    expect(inPlace("BBOX(1, 2, 3, 4, 5)", "BBOX")).toBe("tokens");
    expect(inPlace("BBOX Z(1, 2, 3, 4)", "BBOX")).toBe("tokens");
    expect(inPlace("GEOMETRYCOLLECTION(GEOMETRYCOLLECTION(POINT(1 2)))", "GEOMETRYCOLLECTION")).toBe("tokens");
    expect(inPlace("GEOMETRYCOLLECTION(BBOX(1, 2, 3, 4))", "GEOMETRYCOLLECTION")).toBe("tokens");
    expect(inPlace("GEOMETRYCOLLECTION(POINTS(1 2))", "GEOMETRYCOLLECTION")).toBe("tokens");
  });

  it("a collection left to the tokens still has its well-formed members read in place", () => {
    const text = "S_INTERSECTS(g, GEOMETRYCOLLECTION(POINT(1 2), POINT\u00A0(3 4)))";
    expect(readText(text)).toEqual(readText(text, false));
    expect(outcome(() => readText("x = GEOMETRYCOLLECTION(POINT(1 2), POINT(3))"))).toEqual(outcome(() => readText("x = GEOMETRYCOLLECTION(POINT(1 2), POINT(3))", false)));
  });
});

describe("a number read in place is Number()'s", () => {
  const read = (number: string) => {
    const point = pointOf(number);
    return point === "tokens" ? "tokens" : point.coordinates[0];
  };

  it("the grammar's forms: 1, 1., 1.5, .5, exponents with E or e, a sign, leading zeros", () => {
    for (const number of ["1", "1.", "1.5", ".5", "-.5", "+1", "1E5", "1e5", "1e+5", "1E-7", "00012", "0.000001", "-174.7149324", "123456789012345", "0e0"]) {
      expect(read(number), number).toBe(Number(number));
    }
  });

  it("-0 is −0, in every form", () => {
    for (const number of ["-0", "-0.0", "-0e5", "-.0"]) expect(Object.is(read(number), -0), number).toBe(true);
    expect(Object.is(read("0"), 0)).toBe(true);
    expect(Object.is(read("+0"), 0)).toBe(true);
  });

  it("the edges of the one-operation rule: 15 against 16 digits, 10^22 against 10^23, an exponent of 4 against 5 digits", () => {
    for (const number of [
      "999999999999999", "9999999999999999", "0.999999999999999", "0.9999999999999999", "9007199254740993", "900719925474099.3",
      "1e22", "1e23", "123456789012345e22", "123456789012345e23", "1e-22", "1e-23", "0.0000000000000000000001", "0.00000000000000000000001",
      "1e0022", "1e00022", "000000000000000000001", "1.50000000000000000000", "123456789012345678901", "0.1234567890123456789012345",
      "5e-324", "2.5e-324", "1.7976931348623157e308", "1.7976931348623159e308", "1e400", "-1e400", "1e-400", "1e99999",
    ]) {
      expect(Object.is(read(number), Number(number)), number).toBe(true);
    }
  });

  it("0.7 is the double nearest 0.7: divided by a power of ten, not multiplied by its inverse", () => {
    expect(read("0.7")).toBe(0.7);
    expect(read("0.3")).toBe(0.3);
    expect(read("46.8093489")).toBe(46.8093489);
  });
});

// --- Writing ----------------------------------------------------------------------------------------------------------

type Written = { type: string; coordinates?: any; geometries?: Written[] };

/** WKT written plainly: every number by `String()`, every position of a geometry gathered to decide its `Z`. */
function plainWkt(g: Written): string {
  const number = (x: number) => String(x).replace("e", "E");
  const position = (p: number[]) => p.map(number).join(" ");
  const sequence = (ps: number[][]) => `(${ps.map(position).join(", ")})`;
  if (g.type === "GeometryCollection") return `GEOMETRYCOLLECTION(${g.geometries!.map(plainWkt).join(", ")})`;
  const z = plainPositions(g)[0]?.length === 3 ? " Z" : "";
  switch (g.type) {
    case "Point": return `POINT${z}(${position(g.coordinates)})`;
    case "LineString": return `LINESTRING${z}${sequence(g.coordinates)}`;
    case "Polygon": return `POLYGON${z}(${g.coordinates.map(sequence).join(", ")})`;
    case "MultiPoint": return `MULTIPOINT${z}(${g.coordinates.map((p: number[]) => `(${position(p)})`).join(", ")})`;
    case "MultiLineString": return `MULTILINESTRING${z}(${g.coordinates.map(sequence).join(", ")})`;
    default: return `MULTIPOLYGON${z}(${g.coordinates.map((polygon: number[][][]) => `(${polygon.map(sequence).join(", ")})`).join(", ")})`;
  }
}
function plainPositions(g: Written): number[][] {
  switch (g.type) {
    case "Point": return [g.coordinates];
    case "LineString":
    case "MultiPoint": return [...g.coordinates];
    case "Polygon":
    case "MultiLineString": return g.coordinates.flat();
    case "MultiPolygon": return g.coordinates.flat(2);
    default: return [];
  }
}
const plainMixed = (g: Written) => new Set(plainPositions(g).map((p) => p.length)).size > 1;
const within = (g: unknown) => ({ op: "s_within", args: [{ property: "geometry" }, g] }) as unknown as Cql2Filter;

describe("a geometry is written as a plain writer writes it", () => {
  const cases = generator(3);
  const geometries = Array.from({ length: 10000 }, () => cases.geometry() as Written);

  it("10,000 generated geometries: every type, 2 or 3 numbers, mixed, wrong and missing positions, empty parts, any number", () => {
    const different = geometries.filter((g) => wkt(g as never) !== plainWkt(g)).map((g) => `${JSON.stringify(g)}: ${wkt(g as never)}, plainly ${plainWkt(g)}`);
    expect(different.slice(0, 5)).toEqual([]);
    expect(geometries.filter((g) => wkt(g as never).includes(" Z")).length).toBeGreaterThan(1500);
    expect(geometries.filter((g) => /\dE[+-]/.test(wkt(g as never))).length).toBeGreaterThan(2000);
  });

  it("mixed dimensions, which CQL2-text can't write: found without gathering the positions", () => {
    const different = geometries.filter((g) => mixedDimensions(g as never) !== plainMixed(g)).map((g) => JSON.stringify(g));
    expect(different.slice(0, 5)).toEqual([]);
    expect(geometries.filter(plainMixed).length).toBeGreaterThan(500);
    for (const g of geometries.filter((x) => x.type !== "GeometryCollection").slice(0, 2000)) {
      expect(textProblem(within(g))).toEqual(plainMixed(g) ? { problem: "mixed-dimensions", path: "/args/1" } : undefined);
    }
  });

  it("toText, for the generated geometries that are valid, and the spatial test filters", () => {
    let written = 0;
    for (const g of geometries) {
      const text = outcome(() => toText(within(g))) as { value?: string };
      if (text.value === undefined) continue; // not a valid filter, or mixed: refused before writing
      written += 1;
      expect(text.value).toBe(`S_WITHIN(geometry, ${plainWkt(g)})`);
    }
    expect(written).toBeGreaterThan(800);
    for (const filter of FILTERS.slice(0, 22)) {
      const literal = (filter as unknown as { args: [unknown, Written & { bbox?: number[] }] }).args[1];
      if (!literal.bbox) expect(toText(filter)).toBe(`S_INTERSECTS(geometry, ${plainWkt(literal)})`);
    }
  });

  it("each number as String() writes it, E for the exponent; −0 as 0", () => {
    expect(wkt({ type: "Point", coordinates: [1e21, 1e-7] })).toBe("POINT(1E+21 1E-7)");
    expect(wkt({ type: "Point", coordinates: [-0, 0.1 + 0.2, 5e-324] })).toBe("POINT Z(0 0.30000000000000004 5E-324)");
    expect(wkt({ type: "LineString", coordinates: [[1.5e-10, 2], [3, 4e300]] })).toBe("LINESTRING(1.5E-10 2, 3 4E+300)");
    expect(wkt({ type: "MultiPoint", coordinates: [[1, 2, 3], [4, 5, 6]] })).toBe("MULTIPOINT Z((1 2 3), (4 5 6))");
  });

  it("a position holding something that isn't a number is written as before, piece by piece", () => {
    for (const p of [[1, null], [undefined, 2], ["1e5", 2], [1, "e"], [NaN, Infinity], [true, 1e-7]]) {
      const g = { type: "Point", coordinates: p };
      expect(wkt(g as never), JSON.stringify(p)).toBe(plainWkt(g));
    }
  });

  it("Z from the first position there is, also after an empty part", () => {
    expect(wkt({ type: "Polygon", coordinates: [[], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 0, 1]]] })).toBe("POLYGON Z((), (0 0 1, 1 0 1, 1 1 1, 0 0 1))");
    expect(wkt({ type: "MultiPolygon", coordinates: [[], [[], [[0, 0], [1, 0, 9], [1, 1], [0, 0]]]] })).toBe("MULTIPOLYGON((), ((), (0 0, 1 0 9, 1 1, 0 0)))");
    expect(wkt({ type: "LineString", coordinates: [] })).toBe("LINESTRING()");
  });

  it("what isn't a geometry is still a TypeError", () => {
    expect(() => wkt({ bbox: [0, 0, 1, 1] } as never)).toThrow(TypeError);
    expect(() => wkt({ type: "Circle", coordinates: [0, 0] } as never)).toThrow(TypeError);
    expect(() => mixedDimensions({ type: "Circle", coordinates: [0, 0] } as never)).toThrow(TypeError);
  });
});
