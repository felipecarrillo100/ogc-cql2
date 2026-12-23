/**
 * A geometry or BBOX literal of CQL2-text, read in place: the characters are scanned once, by code, and the value is
 * built directly, without a token per number, sign and parenthesis. A literal of a million vertices then reads in
 * about the time of `JSON.parse`, and without the tokens' memory. Internal to the package.
 *
 * Only the plain shape is read here: space, tab, LF or CR between the parts, and every number followed by one of
 * those, a comma or a closing parenthesis. At anything else (whatever the grammar refuses, `EMPTY`, a sign apart from
 * its number, the grammar's other white space) {@link scanSpatial} gives up, throwing nothing, and the reader takes
 * the literal through its tokens (`read.ts`), which accepts or refuses it and says where. So what is read here is a
 * subset of what the reader accepts, with the same value.
 */

/** `geometryLiteral`'s keywords (a collection's members). */
export const GEOMETRIES: ReadonlySet<string> = new Set(["POINT", "LINESTRING", "POLYGON", "MULTIPOINT", "MULTILINESTRING", "MULTIPOLYGON"]);

/** 10^0 … 10^22: the powers of ten a double holds exactly. */
const POW10 = [1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22];

// The scan's state: the text, the reading position, and whether the literal has left the plain shape.
let text = "";
let at = 0;
let gaveUp = false;

const isSpace = (c: number) => c === 32 || c === 10 || c === 9 || c === 13;

function skipSpace(): void {
  let c = text.charCodeAt(at);
  while (c === 32 || c === 10 || c === 9 || c === 13) c = text.charCodeAt(++at);
}

function giveUp(): undefined {
  gaveUp = true;
  return undefined;
}

/**
 * `signedNumericLiteral`, then a delimiter (left unread). The value is `Number()`'s of the same characters.
 *
 * Most numbers never become a string: with 15 significant digits or fewer, the digits are an integer `w` a double
 * holds exactly, and with a power of ten within 10^±22, also exact, the number is `w × 10^q` in one multiplication or
 * division, which IEEE 754 rounds correctly: the nearest double, which is what `Number()` returns for a decimal of 20
 * significant digits or fewer (Clinger, "How to Read Floating Point Numbers Accurately", 1990; ECMA-262,
 * RoundMVResult, Number::multiply, Number::divide). It must be that one operation: dividing by 10^7 is exact where
 * multiplying by 10^-7 is not. Any other number goes to `Number()`.
 */
function number(): number {
  const start = at;
  let c = text.charCodeAt(at);
  const negative = c === 45;
  if (negative || c === 43) c = text.charCodeAt(++at);
  let w = 0;
  let significant = 0; // digits in w: from the first that isn't a leading zero
  let whole = 0;
  let fraction = 0;
  while (c >= 48 && c <= 57) {
    if (significant > 0 || c !== 48) {
      w = w * 10 + (c - 48);
      significant += 1;
    }
    whole += 1;
    c = text.charCodeAt(++at);
  }
  if (c === 46) {
    c = text.charCodeAt(++at);
    while (c >= 48 && c <= 57) {
      if (significant > 0 || c !== 48) {
        w = w * 10 + (c - 48);
        significant += 1;
      }
      fraction += 1;
      c = text.charCodeAt(++at);
    }
  }
  if (whole === 0 && fraction === 0) return giveUp() ?? 0;
  let exponent = 0;
  let exponentDigits = 0;
  if (c === 69 || c === 101) {
    c = text.charCodeAt(++at);
    const minus = c === 45;
    if (minus || c === 43) c = text.charCodeAt(++at);
    while (c >= 48 && c <= 57) {
      if (exponentDigits < 4) exponent = exponent * 10 + (c - 48);
      exponentDigits += 1;
      c = text.charCodeAt(++at);
    }
    if (exponentDigits === 0) return giveUp() ?? 0;
    if (minus) exponent = -exponent;
  }
  if (!(c === 32 || c === 44 || c === 41 || c === 10 || c === 9 || c === 13)) return giveUp() ?? 0;
  if (significant <= 15 && exponentDigits <= 4) {
    const q = exponent - fraction;
    if (q >= -22 && q <= 22) {
      const value = q < 0 ? w / POW10[-q]! : w * POW10[q]!;
      return negative ? -value : value;
    }
  }
  return Number(text.slice(start, at));
}

/** `point = xCoord yCoord [zCoord]`, up to the delimiter after it. */
function point(): number[] | undefined {
  const x = number();
  if (gaveUp) return undefined;
  skipSpace();
  let c = text.charCodeAt(at);
  if (c === 44 || c === 41) return giveUp();
  const y = number();
  if (gaveUp) return undefined;
  skipSpace();
  c = text.charCodeAt(at);
  if (c === 44 || c === 41) return [x, y];
  const z = number();
  if (gaveUp) return undefined;
  skipSpace();
  return [x, y, z];
}

/** `"(" item {"," item} ")"`. An item is read up to its delimiter, the space after it included. */
function list<T>(item: () => T | undefined): T[] | undefined {
  if (text.charCodeAt(at) !== 40) return giveUp();
  at += 1;
  const items: T[] = [];
  for (;;) {
    skipSpace();
    const value = item();
    if (gaveUp) return undefined;
    items.push(value as T);
    const c = text.charCodeAt(at);
    if (c === 44) at += 1;
    else if (c === 41) {
      at += 1;
      skipSpace();
      return items;
    } else return giveUp();
  }
}

/** `pointText = "(" point ")"`. */
function pointText(): number[] | undefined {
  if (text.charCodeAt(at) !== 40) return giveUp();
  at += 1;
  skipSpace();
  const p = point();
  if (gaveUp) return undefined;
  if (text.charCodeAt(at) !== 41) return giveUp();
  at += 1;
  skipSpace();
  return p;
}

/** `lineStringText` (at least 2 points) and `linearRingText` (at least 4). */
function points(min: number): number[][] | undefined {
  const all = list(point);
  return all === undefined || all.length < min ? giveUp() : all;
}
const lineStringText = () => points(2);
const linearRingText = () => points(4);
const polygonText = () => list(linearRingText);
const boxNumber = (): number => {
  const n = number();
  skipSpace();
  return n;
};

/** `["Z"]`, as a word of its own: before a space or the opening parenthesis. */
function optionalZ(): void {
  skipSpace();
  const c = text.charCodeAt(at);
  if (c !== 90 && c !== 122) return;
  const after = text.charCodeAt(at + 1);
  if (after !== 40 && !isSpace(after)) {
    giveUp();
    return;
  }
  at += 1;
  skipSpace();
}

/** After a geometry's keyword: `["Z"]` and its text. */
function geometryText(keyword: string): unknown {
  optionalZ();
  if (gaveUp) return undefined;
  switch (keyword) {
    case "POINT":
      return { type: "Point", coordinates: pointText() };
    case "LINESTRING":
      return { type: "LineString", coordinates: lineStringText() };
    case "POLYGON":
      return { type: "Polygon", coordinates: polygonText() };
    case "MULTIPOINT":
      return { type: "MultiPoint", coordinates: list(pointText) };
    case "MULTILINESTRING":
      return { type: "MultiLineString", coordinates: list(lineStringText) };
    default:
      return { type: "MultiPolygon", coordinates: list(polygonText) };
  }
}

/** A collection's member: a geometry's keyword, in any case, and its text. No collection inside one. */
function member(): unknown {
  const start = at;
  let c = text.charCodeAt(at);
  while ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) c = text.charCodeAt(++at);
  const keyword = text.slice(start, at).toUpperCase(); // ASCII letters only
  if (!GEOMETRIES.has(keyword) || (c !== 40 && !isSpace(c))) return giveUp();
  return geometryText(keyword);
}

/**
 * The `spatialInstance` whose keyword (`POINT` … `MULTIPOLYGON`, `GEOMETRYCOLLECTION` or `BBOX`, in upper case) ends
 * at `from`: its CQL2-JSON value and where it ends, or `undefined` when it isn't in the plain shape, to be read
 * through the tokens. It never throws.
 */
export function scanSpatial(source: string, from: number, keyword: string): { readonly value: unknown; readonly end: number } | undefined {
  text = source;
  at = from;
  gaveUp = false;
  let value: unknown;
  if (keyword === "BBOX") {
    // `bboxText`: west, south, [min,] east, north[, max].
    skipSpace();
    const numbers = list(boxNumber);
    if (numbers !== undefined && numbers.length !== 4 && numbers.length !== 6) giveUp();
    value = { bbox: numbers };
  } else if (keyword === "GEOMETRYCOLLECTION") {
    optionalZ();
    value = { type: "GeometryCollection", geometries: gaveUp ? undefined : list(member) };
  } else value = geometryText(keyword);
  const end = at;
  text = "";
  return gaveUp ? undefined : { value, end };
}
