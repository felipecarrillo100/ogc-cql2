# Changelog

All notable changes to this package are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Since 1.0.0, a minor version adds and never breaks (README,
"Versioning and stability"); before it, a minor version could change the API.

## [1.7.3] - 2026-12-23

### Performance

- **Reading a large geometry literal (`fromText`):** every number, sign and parenthesis of a literal became a token
  before the geometry was built. A literal in the plain shape is now read where it stands, and a number of 15
  significant digits or fewer is converted in the same pass (one exact division or multiplication). A
  1,000,000-vertex polygon (22 MB of text): 429 ms → 135 ms in Node 24, 509 → 192 ms in Node 22, 400 → 175 ms in
  Chrome 159, 303 → 118 ms in Firefox 162; across polygons, multipolygons and Z, 2.3 to 5 times faster (1.5 to 2.2
  times with 17-digit numbers), now 1 to 2.3 times `JSON.parse` of the same geometry. Peak memory while reading
  that polygon: 527 MB → 153 MB (Node 24), against 119 MB for `JSON.parse`.
- **Writing one (`toText`, and the `sqlite` dialect's literals with SpatiaLite):** 1.2 to 1.8 times faster; the same
  polygon, 433 → 341 ms in Node 24, 270 → 213 ms in Chrome, 336 → 192 ms in Firefox. `textProblem` on a geometry no
  longer gathers its positions (2.4 ms → 0.2 ms per 100,000 vertices).
- Nothing else changes: what is accepted, returned (every number to the bit), refused (the same error at the same
  position) and written is what 1.7.2 gives, compared build against build on 17,254 texts of the package's own,
  300,000 generated texts, 500,000 generated numbers and 433,630 writer cases in Node 22 and 24, and on a subset in
  Chrome and Firefox, with no difference; the test suite keeps the comparison, the reader's token path as reference.

## [1.7.2] - 2026-12-10

### Performance

- **`S_INTERSECTS` in memory, with a large literal:** `evaluate` and `toPredicate` tested a point against every
  segment and every polygon of the literal, so the time grew with the literal's whole vertex count: 2,000 points
  against a 50-polygon, 195,000-vertex MultiPolygon (a country's regions) took 3.4 s in Chrome and 8.5 s in Firefox.
  Each polygon now has its own bounding box, and a ring of 64 vertices or more an index of its edges by latitude band,
  prepared once per literal, so a point looks only at the edges near it. The same 2,000 points, through
  `toPredicate`, literal preparation included: 3.4 s → 34 ms in Chrome 158, 8.5 s → 47 ms in Firefox 160, 6.0 s →
  42 ms in Node 24; against one 24,000-vertex polygon, 154 ms → 13 ms. A line or polygon feature skips the literal's
  polygons whose box it doesn't touch: 300 small polygons against the same literal, 4.9 s → 0.45 s, 300 lines,
  12.0 s → 0.95 s (Node). The answers are unchanged: boundaries included, exact orientation, checked against the
  previous code on 262,200 generated cases and against a plain reference in the test suite. The SQLite engine's
  `cql2_intersects` shares the code and gains the same.
- Asked for by an application that filters features on a map with `toPredicate`.

## [1.7.1] - 2026-12-01

### Documentation

- **A covering on a table with an R-tree index:** `SqlColumn.covering`'s comment and the DuckDB guide said DuckDB 2.0
  fails on such a table. Only DuckDB 2.0.0 does (duckdb-spatial #906); 1.4, 1.5 and 2.0.1 or later answer it, exactly
  (98 filters against `evaluate` with GEOS, on 2.0.1: no difference). No change in the SQL `toSql` writes. On 2.0.x
  a bbox across the antimeridian is planned without the R-tree when a covering is given (still exact); on 1.5.4 it
  uses the index. The measurements are in `docs/duckdb-covering-research.md`.

### Tests

- The canary for that case expects the failure from DuckDB 2.0.0 only (`npm run check:duckdb` failed on 2.0.1, which
  fixes it), so a later release that fails again is noticed.

## [1.7.0] - 2026-11-17

### Added

- **Literals in another CRS** (OGC API Features Part 3's `filter-crs`, Requirement 8), asked for by a server built on
  the package: a CQL2-text filter in EPSG:3857, or in EPSG:4326 east or west of 90°, was refused while it was read.
  CQL2's own Example 12 (`filter-crs` EPSG:32635) was refused too.
  - **`validate` and `fromText` take `crs84: false`:** the literals' numbers aren't checked against CRS84's ranges,
    nor a box's axis order; everything else is. The default stays CRS84, strict, as Part 3's Conformance Test 10
    requires.
  - **`toSql` takes `literals: { srid, yx }`:**
    - `yx` (latitude or northing first, as EPSG:4326) swaps the axes, on every dialect;
    - an SRID other than 4326 is reprojected by the database: PostgreSQL, with PostGIS's `ST_Transform` in a scalar
      subquery, computed once, the GiST index still used. Elsewhere it is `unsupported` (`details.srid`);
    - `sqlReprojects(options)` says where.
    - The comparison stays planar in CRS84. Two literals are then decided by the database, after its transform. A box
      running backwards is refused outside 4326.
  - **`evaluate` and `toText` stay CRS84:** an application converts first.
  - **Tested on PostGIS 3.1–3.7, amd64 and arm64,** in EPSG:3857, EPSG:4326 and UTM:
    - every literal selects exactly what it selects converted to CRS84 first;
    - with GEOS 3.13 or later, exactly what `evaluate` selects.
  - SQL without `literals` is unchanged, byte for byte.
- **`SqlLiterals`** (the type) and **`sqlReprojects`** in `ogc-cql2/sql`.
- **`unsupported`** gains a case: `toSql`'s `literals` in an SRID the dialect doesn't reproject (`details.srid`). A
  filter valid against `sqlConformance` is still never refused otherwise.
- demo-server's query route takes `"filter-crs"`:
  - EPSG:4326 (latitude first) on every SQL store, EPSG:3857 on PostgreSQL;
  - a 400 for a CRS the store doesn't take, or a 3857 literal outside EPSG's area of use.

### Documentation

- **[Literals in another CRS](docs/guide/spatial.md#literals-in-another-crs-filter-crs)** in the guide:
  - reading, converting or giving `toSql` the CRS;
  - boxes and boundaries after conversion;
  - coordinates outside a CRS's area of use, which the server refuses;
  - the one silent mistake.
- **JSTS as `evaluate`'s spatial engine,** beside GEOS: the adapter and what was measured (the standard's Table 14
  right, the same answers as GEOS on the US states, 5 to 6 times slower).

## [1.6.2] - 2026-11-16

### Fixed

- **SQL Server: text with trailing U+0000** compares as `evaluate` compares it. SQL Server compares binary values as if
  the shorter had trailing zero bytes, so the text views (`=`, `<>`, `<`, `<=`, `>`, `>=`, IN, with or without CASEI /
  ACCENTI) found `'a'` = `'a\u0000'` and `'' = '\u0000'` (since 1.5.0). U+0000 and U+0001 are now recoded before the
  comparison, keeping code point order. The SQL of the other dialects is unchanged.
- **A leap second is accepted:** `TIMESTAMP('2016-12-31T23:59:60Z')` was refused as `invalid-timestamp`, though the
  standard's grammar and RFC 3339 allow second 60. It is now compared as the last millisecond of its minute,
  `2016-12-31T23:59:59.999Z`, in literals, in `evaluate`'s data, and in each dialect's reading of text (`cql2_instant`
  in SQLite, DuckDB, PostgreSQL, Oracle and SQL Server): epoch time has no leap seconds. Native timestamp columns can't
  hold one (each engine rolls it over or refuses it), so they are unchanged. Second 61 stays refused. Users of
  `postgresFunctions`, `oracleFunctions` or `sqlserverFunctions` run them again to get the new `cql2_instant`.
- **`validate`'s messages for array elements** read `"tags" holds strings, and this is a number.` and `"tags" holds
  strings and "counts" numbers: they can't be compared.`, where they read "holds a string elements" (since 1.6.0). The
  codes and paths are unchanged.

### Documentation

- **README, "Upgrading to 1.6.1 and 1.6.2":** what each change means for existing filters and what to do, and what was
  decided against, with the reasons: refusing a decimal against an `integer` queryable, converting between dates and
  timestamps in an interval, and `MULTIPOINT` without each point's parentheses.
- **The validating guide:** an `integer` queryable is checked as a number, and why.

## [1.6.1] - 2026-11-16

A review against the standard's latest text (OGC 21-065r2, its grammar and JSON schema, the 1.0.1 draft, and its open
issues). Where the package read more than the standard allows, it now follows the standard.

### Changed

- **`fromText` refuses parentheses the grammar doesn't have,** as `invalid-text` at the `(`. The grammar puts
  parentheses only around a boolean or an arithmetic expression, so `x = ('a')`, `x = (TRUE)`,
  `x = (DATE('2020-01-01'))`, `x IN (('a'))`, `S_INTERSECTS(g, (POINT(1 2)))` and `(name) LIKE 'a%'` were read as
  if unparenthesized, and are now refused. A list in parentheses outside the array functions (`x = ('a', 'b')`,
  `x = ()`) is refused too. `toText` never wrote these forms.
- **Inside an array, `(` always opens a nested array:** `A_EQUALS(tags, (('a')))` was read as `('a')`, a different
  filter. It is now the array holding `('a')`, which the profile refuses (`invalid-filter`), as it refuses
  `(('a', 'b'))`. The standard's grammar allows both readings of one element in parentheses (OGC issue #972); the
  package reads the one that never changes a filter silently.

### Fixed

- **`interval` is a property name** where no `(` follows: INTERVAL isn't in the standard's list of keywords (§8.2).
  `toText` still writes it quoted.
- **Lowercase `t` and `z` in a CQL2-text timestamp** are read (`TIMESTAMP('2020-01-01t00:00:00z')`): ABNF strings are
  case-insensitive (§8.2). The filter has `T` and `Z`, as CQL2-JSON's schema requires; CQL2-JSON is unchanged.

### Tests

- Conformance Test 23 (Accent-insensitive Comparison) on the standard's data, in memory, SQLite and both DuckDB
  engines. Three of its printed counts are off by one (OGC issue #1011): the counts tested are the ones the standard's
  rules give.

## [1.6.0] - 2026-11-16

The Array Functions class: a property holding an array compared with a set of values, or with another array
property, in every part and every engine. Arrays can be held natively (PostgreSQL arrays, DuckDB lists) or as JSON
(PostgreSQL `jsonb`, GeoPackage text as GDAL writes list fields, Oracle, SQL Server). A minor version: every filter
valid in 1.5.0 gives the same SQL, the same text and the same answers.

### Added

- **Array Functions** (OGC 21-065r2 §7.9, Requirement 16), in `validate`, `toText`, `fromText`, `evaluate` and every
  `toSql` dialect: `a_equals`, `a_contains`, `a_containedBy`, `a_overlaps`. CQL2-text writes an array as `('a', 'b')`,
  and the empty one as `()`.
  - New `Cql2Filter` members: `ArrayPredicate` (a property, then a set of literals) and `OperandArrayPredicate` (with
    Property-Property Comparisons: a literal first, two properties, two literals). Also `CONFORMANCE.arrays`, appended
    last.
  - **Array queryables:** `{ type: "array", items }`. `items` types the literal elements (`type-mismatch`) and says
    how two array properties compare.
  - **What CQL2 leaves open, decided the same everywhere:**
    - the arrays are sets: order and repeats don't matter;
    - a NULL or missing value, or one that isn't an array, gives NULL;
    - a NULL element is left out;
    - elements compare as `=` does, never converted: `1` = `1.0`, `true` ≠ `1`, `"1"` ≠ `1`, text exactly after NFC,
      and a string as a day against a date, as an instant against a timestamp;
    - a filter's elements are strings, numbers, booleans, dates and timestamps. Anything else inside an array is
      refused as `outside-profile`.
- **In SQL,** a column holds arrays natively, by its type, or as JSON, declared with **`SqlColumn.items`**:
  - `postgres`: native arrays (`text[]`, `float8[]`, `date[]`…) and `jsonb` / `json`. New in `postgresFunctions`:
    `cql2_text_array` and its siblings (IMMUTABLE, so a GIN index on one serves the four functions) and
    `cql2_json_double`. Run it again after upgrading.
  - `duckdb`: lists (`VARCHAR[]`, `DOUBLE[]`…), in Node and DuckDB-WASM.
  - `sqlite`: JSON text, as GDAL writes GeoPackage list fields, through `cql2_array` and `cql2_array_pair`, new in
    `sqliteFunctions`. They run `evaluate`'s own code on the value as `JSON.parse` reads it.
  - `oracle`: the `JSON` type, and JSON text in VARCHAR2 or CLOB, through `JSON_TABLE`.
  - `sqlserver`: JSON text in nvarchar or varchar, and the `json` type of SQL Server 2025, through `OPENJSON`.
- **`postgresValue`, `duckdbValue`, `oracleValue`, `sqlserverValue`** serve an array column as the dialect compares
  it. JSON text is served for the application to `JSON.parse`.
- **`sqlConformance`** lists Array Functions for every dialect, and `evaluateConformance` lists it with or without a
  `spatialEngine`.
- **The guide:** a page, [Array filters](docs/guide/arrays.md), and an Array Functions section on each database's
  page.

### Changed

- The standard's array examples (`clause7_15`, `example79`–`example82`) are now valid by default, where 1.5.0 refused
  them as `outside-profile`.

### Documented, where the engines differ

- **No index serves the JSON stores:** each value is read and checked, because a value that isn't an array gives
  NULL, never an error. PostgreSQL's native arrays take a GIN index on `cql2_text_array(column)` and its siblings.
- **Stored text is assumed to be in NFC** in Oracle and SQL Server, as for their text columns.
- **Oracle:** a lone surrogate (`"\ud800"`, no Unicode text), compared between a text column and a `JSON` column,
  can be decided otherwise than on the served values.
- **SQL Server:** a JSON number below 2.2250738585072014e-308 in magnitude (subnormal) reads as 0; T-SQL has no exact
  reading of it.
- **DuckDB** holds arrays as lists only, not as JSON text.

### Tested

- The standard's array examples, and conformance tests 44 and 45.
- Generated array filters against `evaluate`, over values chosen where engines disagree: NULL arrays and elements,
  repeats, `[]`, `""`, `"a "`, `"A"`, NFC and NFD, `1` / `1.0`, `-0`, dates and instants as text, integers beyond
  2^53, `1e400`, lone surrogates, `\u0000`, and malformed or non-array JSON. No differences on:
  - PostgreSQL 13.5 and 18 (amd64 and arm64), native arrays and `jsonb`;
  - DuckDB 2.0.0 and 1.5.4 in Node, and DuckDB-WASM 1.33.1-dev57.0 in Chrome;
  - SQLite (`node:sqlite`) and a GeoPackage that GDAL reads;
  - Oracle AI Database 26ai Free 23.26.3, also under other NLS settings;
  - SQL Server 2022 and 2025, in a case-insensitive database and in a case- and accent-insensitive UTF-8 one, also
    under another language and date format.
- demo-server serves an arrays collection from each store: GeoParquet, GeoPackage, PostgreSQL, Oracle and SQL Server.
- **The stand-in for DuckDB-WASM's engine moved** from `@duckdb/node-api` 1.4.3 to 1.5.4, the engine DuckDB-WASM
  1.33.1-dev57.0 ships. Under the full test run, node-api 1.4.3 deadlocked when a registered JavaScript function ran
  inside a correlated `unnest` or a lambda. DuckDB 1.5.4, 2.0 and DuckDB-WASM never did, and the `duckdb` dialect
  writes neither form.

## [1.5.0] - 2026-11-15

Two more SQL databases, for enterprise GIS: **Oracle Database** and **SQL Server**, each selecting exactly what
`evaluate` selects, but for the rules each documents. A minor version: every existing filter gives the same SQL, the
same text and the same answers as in 1.4.0.

### Added

- **Dialect `oracle`** in `ogc-cql2/sql`, for Oracle Database 23ai and later, with Oracle Spatial: every conformance
  class.
  - Text in code point order whatever the session's NLS settings, and numbers as BINARY_DOUBLE.
  - Instants as UTC (a DATE is a date-time with no zone, or a day with `format: "date"`).
  - Every spatial relation, planar, with a tolerance of 1e-10.
  - `:1` placeholders, each read once.
- **`oracleFunctions(schema?)`**: the statements, an array run one at a time, that create what the dialect calls.
  - CASEI and ACCENTI with the package's own Unicode normalization;
  - the day and instant readers;
  - `%` and `^`;
  - `cql2_geometry`, which builds literals exactly;
  - `cql2_relate`, the spatial relations;
  - `cql2_planar`, for the spatial index.
- **`oracleValue(column, sqlColumn)`**: the SELECT expression that serves each column as the dialect compares it.
- **`SqlColumn.spatialIndex`** (`oracle`): the geometry column has a planar spatial index, on `cql2_planar(column)`.
  The candidates are found through it first, outside a NOT. A column's own SRID 4326 index is geodetic, and loses
  planar candidates.
- **Dialect `sqlserver`**, for SQL Server 2022 and later: every class but Spatial Functions.
  - Text compared as UTF-8 bytes (code point order, no blank padding).
  - Numbers as float, and arithmetic that never raises an error.
  - S_INTERSECTS on `geometry` through `STDistance`, with the spatial index.
  - `@p1` named placeholders.
- **`sqlserverFunctions(schema = "dbo")`**: the T-SQL batches that create the dialect's functions: CASEI and ACCENTI
  (the package's own normalization), LIKE with `_`, the day and instant readers, and arithmetic.
- **`sqlserverValue(column, sqlColumn)`**, and **`SqlColumn.srid`** for `sqlserver`: a geometry column's SRID, in which
  the literal is built.
- **`sqlConformance`** lists every class for `oracle`, and all but Spatial Functions for `sqlserver`.
- **The guide:** a page for each, [Oracle Database](docs/guide/oracle.md) and [SQL Server](docs/guide/sqlserver.md).

### Documented, where these databases differ

- **Oracle:**
  - `''` is NULL there: comparisons with an empty string are decided when the SQL is built, and a value made only of
    accent marks is NULL under ACCENTI;
  - stored text is assumed to be in NFC;
  - geometries within 1e-10 of each other's boundary may be decided either way (measured: points within 1.4e-14° of a
    US state's boundary);
  - a GeometryCollection whose own members meet can get other answers than GEOS's, but for S_INTERSECTS and
    S_DISJOINT;
  - folded text, or NVARCHAR2 as VARCHAR2, can't be longer than 4,000 bytes (the query fails);
  - `NLS_CALENDAR` must be GREGORIAN.
- **SQL Server:**
  - Spatial Functions aren't translated (SQL Server's grid differs from GEOS on boundaries), S_DISJOINT with them:
    write NOT S_INTERSECTS;
  - a point within rounding of a boundary may be decided either way;
  - an invalid geometry makes the query fail;
  - stored text is assumed to be in NFC;
  - an nvarchar column in `Latin1_General_100_BIN2` can't be compared exactly;
  - `^` close to the largest float gives NULL.
- **Both:** characters added after Unicode 15.0.0 are decomposed by the database's own Unicode version, as between
  the other engines.

### Tested

- **Oracle:** Oracle AI Database 26ai Free 23.26.3, with `oracledb` 26.0.0.
- **SQL Server:** 2022 (16.0.4305.5) and 2025 (17.0.5035.5), with `mssql` 12.7.13.
- **How:** demo-server's differential tests (thousands of generated filters against `evaluate`, the spatial ones
  against GEOS on the US states), the functions checked exhaustively against `evaluate`. Live, not in CI.

## [1.4.0] - 2026-11-02

Each engine now says which conformance classes it supports, so an application validates a filter against them
before evaluating it, as it does against a server, and a filter UI offers only what the engine supports. And a
developer guide. A minor version: every filter gives the same SQL, the same text and the same answers as in 1.3.0.

### Added

- **`evaluateConformance(options?)`** in `ogc-cql2/evaluate`: the classes `evaluate`, `toEvaluator` and `toPredicate`
  support with those options, as conformance URIs. Every implemented class without a `spatialEngine` but Spatial
  Functions; every class with one. It takes `toPredicate`'s options.
- **`sqlConformance(options)`** in `ogc-cql2/sql`: the classes `toSql` translates: every class on `postgres` and
  `duckdb`; on `sqlite`, Spatial Functions only with `spatialite: true`. It takes `toSql`'s options, `columns`
  optional. It says what the SQL needs, not what the database has installed (PostGIS, DuckDB's spatial extension, the
  package's functions).
- Both promise that a filter `validate` accepts against them (`{ conformance }`) is never refused as `unsupported`
  with the same options: `toEvaluator` and `toSql` now refuse through the same lists. Each is a new array, in
  `CONFORMANCE`'s order, to change at will, and grows with minor versions as classes are implemented.
- **The developer guide**, `docs/guide/` in the repository: one page per task (filtering in memory, validating and
  filter UIs, CQL2-text, SQL backends and each database) and per class. The README is now the overview, linking to it.

### Fixed

- **`filterProperties`** missed the properties at the ends of an `INTERVAL` (1.3.0): `T_DURING(INTERVAL(start, end),
  …)` listed none.
- **Documentation:** `s_disjoint` belongs to the Spatial Functions class, so `evaluate` refuses it without a
  `spatialEngine`, and `toSql` on `sqlite` without SpatiaLite, as they always did. The README and the doc comments
  said it always worked in memory. With an engine, `s_intersects` and `s_disjoint` still use the package's own exact
  engine.
- **Documentation:** a geometry literal first was described as not accepted. Since 1.1.0 it is, with Property-Property
  Comparisons.

### Changed

- The `unsupported` message no longer says "yet" (messages aren't covered by the stability policy; the code and
  `details.conformance` are unchanged).

### Tested

- The promise on 6,525 filters (the standard's examples, spatial literals under every relation, the generated
  corpora) under every option set: each filter compiles exactly when it validates against the list, and is otherwise
  refused as `unsupported`.
- Compared with 1.3.0 on 29,275 filters (234,200 outputs: `evaluate` with and without GEOS, each dialect with and
  without SpatiaLite): the same SQL, answers and refusals.
- demo-server's stores declare exactly the classes they declared before, now from these functions; the playground,
  in headless Chrome, ticks each source's classes and refuses up front what its engine can't evaluate.

## [1.3.0] - 2026-11-02

The Temporal Functions class: how instants and intervals relate, in every part and every engine, for the queries a
time slider or a `datetime` parameter sends (`T_INTERSECTS(updated, INTERVAL('2026-01-01T00:00:00Z', '..'))`). A minor
version: every filter valid in 1.2.0 gives the same text and the same answers, except on rows holding an infinite date
or timestamp (Fixed, below).

### Added

- **Temporal Functions** (OGC 21-065r2 §7.11), in `validate`, `toText`, `fromText`, `evaluate` and every `toSql`
  dialect: the fifteen functions `t_after` … `t_starts`, and interval literals, `{ "interval": [start, end] }`, each
  end a date, a timestamp, a property or `".."`.
  - New `Cql2Filter` member: `TemporalPredicate`, with `TemporalOperator`, `TemporalOperand`, `IntervalLiteral` and
    `IntervalEnd`; `CONFORMANCE.temporal`.
  - The relations are OWL-Time's on the interval ends: intervals closed at both ends, an instant an interval of zero
    length, `".."` unbounded. NULL when an operand is NULL, so also for an interval with a NULL end or beginning after
    it ends.
  - The ten relations of intervals only refuse an instant (`wrong-arguments`), as the standard says. An interval with
    a date at one end and a timestamp at the other is refused (`type-mismatch`): values are never converted.
  - A literal first, or a property second, also needs Property-Property Comparisons.

### Changed

- The standard's temporal examples (`clause7_12`, `clause7_13`, `clause7_17`, `example20`–`example22`,
  `example53`–`example59`, `example61`, `example62`, `example64`–`example67`) are now valid by default, where 1.2
  refused them as `outside-profile`. `example60` and `example63`, which mix a date and a timestamp in one interval
  against the standard's own rule, are refused as `type-mismatch`.
- `duckdb`: an instant literal is a parameter as text (`"1672531200000"`), as numbers already were, so `params` holds
  a string where it held a number. The SQL casts it, so it selects the same rows (see Fixed).
- `postgres` and `duckdb`: an infinite date or timestamp is served (`postgresValue`, `duckdbValue`) as its text,
  `infinity` or `-infinity`, where PostgreSQL's served value, and DuckDB's for `TIMESTAMP WITH TIME ZONE`, was NULL.

### Fixed

- **Infinite dates and timestamps** (PostgreSQL, and DuckDB's DATE): a comparison now gives NULL, as `evaluate` gives
  on the served value, where it compared them as later or earlier than every value, and `isNull` agrees with
  `evaluate`. On a DATE column the check keeps PostgreSQL's index.
- **DuckDB 1.4 in Node:** `@duckdb/node-api` 1.4 binds a JavaScript number parameter as a 32-bit integer, so every
  comparison with a timestamp literal compared a wrapped number. DuckDB 2.0 and DuckDB-WASM were right.

### Documented

- The standard's links for T_STARTEDBY and T_STARTS are swapped; its tests follow the names, and so does the package.

### Tested

- The standard's own temporal tests on its test data: all 72 rows (Annex A's 36, and Table 16's 36 with the operands
  swapped) in `evaluate`, SQLite and DuckDB 2.0 and 1.4.3.
- Generated temporal filters against `evaluate` (NULL ends, equal ends, a start after its end, `".."`, sub-millisecond
  values, dates and timestamps held as text, and ±infinity): SQLite, DuckDB (also with a `nocase` collation and
  another time zone), DuckDB 1.4.3, DuckDB-WASM, PostgreSQL 17 and 18 agree; the kitchen sink, with a second instant
  `until`, gives the same features from all four of demo-server's stores.

## [1.2.0] - 2026-11-02

The Arithmetic Expressions class: numbers computed from numbers and number properties, in every part and every
engine, for scaling and ratios (`area > population * 0.001`). A minor version: every filter valid in 1.1.0 gives the
same SQL, the same text and the same answers.

### Added

- **Arithmetic Expressions** (OGC 21-065r2 §7.12, Requirement 19), in `validate`, `toText`, `fromText`, `evaluate`
  and every `toSql` dialect: `+ - * / % div ^` wherever a number goes (comparisons, `between`, `in`), nested.
  - New `Cql2Filter` members: `ArithmeticExpression`, `ArithmeticComparison`, `ArithmeticBetween`, `ArithmeticIn`
    (the 1.1 interfaces are unchanged); `CONFORMANCE.arithmetic`.
  - What CQL2 leaves open, decided the same everywhere: numbers are doubles (`5 / 2` is 2.5); `div` rounds toward
    zero and `%` is its remainder; a result that isn't a finite number is NULL, never an error; an expression of
    literals is computed once.
  - An expression on the left, or a property in one on the right, also needs Property-Property Comparisons.
- `sqliteFunctions.cql2_arithmetic`, and `cql2_arithmetic` in `postgresFunctions`: run it again after upgrading.
  PostgreSQL's own errors (division by zero, a power outside its domain, overflow, underflow) become those results.

### Changed

- The standard's arithmetic examples (`clause6_02c`, `clause7_19`, `example72`–`example78`, `example85`) are now
  valid by default, where 1.1 refused them as `outside-profile`.

### Documented

- `^` is exact when the power is; otherwise each engine's own `pow`, which differ in the last bit (measured: about one
  case in five hundred), so a comparison exactly on such a value may differ by engine.

### Tested

- The standard's own test, Table 17 (Annex A.14, conformance test 53), on its test data: all 13 rows in `evaluate`,
  SQLite and DuckDB 2.0 and 1.4.3; test 54.
- Generated expressions against `evaluate` (zero divisors, signs, fractions, NaN, ±Infinity, overflow and underflow):
  SQLite, DuckDB (also with a `nocase` collation and another time zone), DuckDB 1.4.3, DuckDB-WASM, PostgreSQL 17 and
  18 agree; the kitchen sink gives the same features from all four of demo-server's stores.

## [1.1.0] - 2026-11-02

The Property-Property Comparisons class: a property or a literal on either side, in every part and every engine. A
minor version: every filter valid in 1.0.0 gives the same SQL, the same text and the same answers.

### Added

- **Property-Property Comparisons** (OGC 21-065r2 §7.10, Requirement 17), in `validate`, `toText`, `fromText`,
  `evaluate` and every `toSql` dialect:
  - a property on the right and a literal on the left: comparisons, `between` (properties as bounds), `in`
    (properties among the items), the left side of `like` (its pattern stays a literal), and either place of a
    spatial function;
  - new `Cql2Filter` members: `OperandComparison`, `OperandLike`, `OperandBetween`, `OperandIn`,
    `OperandSpatialPredicate` (the 1.0 interfaces are unchanged);
  - `CONFORMANCE.propertyProperty`, so `validate`'s default accepts the class; a server that leaves it out of its
    `conformance` gets `needs-conformance`.
- `evaluate`'s **`queryables`** option: two properties holding dates or instants compare as such, as the SQL
  engines' typed columns do.
- `duckdbFunctions.cql2_compare` (two columns under `casei` / `accenti`) and `sqliteFunctions.cql2_intersects_pair`
  (two geometry columns). Code that registers the functions by iterating over them picks them up.

### Changed

- A filter with a literal on the left or a property on the right is now valid by default, where 1.0 refused it as
  `outside-profile`: the standard's examples `clause7_16`, `example46`, `example49`, `example83` and `example84`
  among them.
- A `like` pattern that is a property is `wrong-arguments` (the grammar's `patternExpression` is never a property),
  where 1.0 named the Property-Property class.

### Fixed

- `evaluate` orders NaN, which only `getProperty` can give, as equal to itself and greater than every other number,
  from either side, as PostgreSQL and DuckDB do. 1.0 found it greater only on the left: no 1.0 result changes, since
  the property was always on the left there.

### Tested

- The standard's own test, Table 16 (Annex A.12, conformance test 49), on its test data
  (`test/fixtures/ogc/data/`, modified as its notice says): its 34 rows outside the spatial and temporal classes in
  `evaluate`, SQLite and DuckDB 2.0 and 1.4.3; its 31 spatial rows on Natural Earth with GEOS. Tests 46–48 and 50.
- Generated filters on every pair of columns, against `evaluate`: SQLite, DuckDB (also with a `nocase` collation and
  another time zone), DuckDB-WASM and PostgreSQL agree; the kitchen sink gives the same features from all four of
  demo-server's stores. Two geometry columns, a literal first and two literals, against GEOS: SQLite (with
  SpatiaLite), DuckDB and PostGIS agree.
- Found while testing: `ST_Equals` holds for two empty geometries in PostGIS and in DuckDB, GEOS's matrix doesn't. A
  literal is never empty; two columns are guarded.

## [1.0.0] - 2026-11-01

The API freeze: 0.12.0's API, now kept stable under the policy in the README's "Versioning and stability". From here
on, a breaking change needs a major version; minor versions add (filter shapes, codes, classes, dialects). No change to
any function, option or type since 0.12.0, and none to what any filter selects.

### Documented

- SpatiaLite needs GEOS 3.13 or later for a GeometryCollection literal (README, `SqlOptions.spatialite`): with GEOS
  3.12 (Ubuntu 24.04's build), S_TOUCHES and S_OVERLAPS against a collection of a point and a line select other rows
  than `evaluate`. Found while setting up CI on Linux; GEOS 3.14 (Ubuntu 26.04) and 3.15 agree.

### Tested

- Continuous integration on GitHub Actions (checks only: nothing is published from it): the typecheck, the tests, the
  build and its checks on Node 22 and 24, Linux amd64 and arm64, and demo-server's tests against PostgreSQL + PostGIS,
  on every push; the newest DuckDB engines weekly.

## [0.12.0] - 2026-11-01

The last breaking changes before 1.0.0, and what 1.0.0 will keep stable.

### Changed (breaking)

- **Node 22 or later** (`engines`). Node 20 reached its end of life on 2026-04-30; stay on 0.11.x for it.
- **`OTHER_CONFORMANCE` is removed,** for `CQL2_CONFORMANCE`, under the same keys:
  `OTHER_CONFORMANCE.temporal` → `CQL2_CONFORMANCE.temporal`. It listed the classes not implemented yet, so it would
  have lost a key with each class implemented. The classes not implemented are those of `CQL2_CONFORMANCE` that
  `CONFORMANCE` doesn't hold.

### Added

- `CQL2_CONFORMANCE`: CQL2 1.0's twelve filter classes, fixed as the standard is (not the two encoding classes).
  `CONFORMANCE`, the implemented ones, takes its values from it.
- **The stability policy** (README, "Versioning and stability"): what 1.0.0 keeps stable, and what minor versions add
  as the package grows (filter shapes, codes, classes, dialects), so code keeps a default case. The README's Validate
  section tells a server to pass the classes it declares.

### Changed

- `SqlColumn.covering` on a DuckDB table with an R-tree index: the documented failure is DuckDB 2.0's alone. DuckDB
  1.4 and 1.5 (DuckDB-WASM's engines) answer such a query exactly, still through the index; leaving the covering out
  stays the advice, as the index is faster on its own. The canary expects the failure on DuckDB 2.0 and later only.
  Reported upstream: [duckdb-spatial #906](https://github.com/duckdb/duckdb-spatial/issues/906).

## [0.11.0] - 2026-11-01

Reading CQL2-text: `ogc-cql2/parse`, for servers that receive the `filter` parameter of OGC API Features Part 3 as
text (`filter-lang=cql2-text`, its default).

### Added

- `ogc-cql2/parse`, a new entry point: `fromText(text, options?)` reads CQL2-text into CQL2-JSON, then checks it
  against the profile with `validate`'s options (queryables, conformance classes). It reads the standard's whole
  grammar (`cql2.bnf`, tag `cql2-1.0.0`), every class, so valid CQL2 outside the profile is refused as
  `invalid-filter`, naming the class, as it is in CQL2-JSON. It reads as the grammar says:
  - keywords in any case, and property names in double quotes;
  - Requirement 21's escapes (`''`, `\'`, `\a \b \t \n \v \f \r`), with `\%` and `\_` kept in LIKE patterns;
  - the NOT forms as the standard's JSON writes them;
  - geometries with `Z` optional;
  - the standard's JSON names.

  What the grammar doesn't define is refused, never guessed: `EMPTY`, `!=`, an undefined escape, a keyword as a bare
  property name, and anything left over after the filter.
- `Cql2ErrorCode` `invalid-text`: text that isn't CQL2-text, with `details.position` (a UTF-16 index) and
  `details.expected`.

### Fixed

- `toText`:
  - It refuses a string holding a character CQL2-text strings can't hold (U+0000–U+0006, U+000E–U+001F, U+FFFE,
    U+FFFF, a lone surrogate) as `not-expressible`, with the new `textProblem` code `"character"`. Before, it wrote
    them as they are, which isn't valid CQL2-text. BEL, BS, tab, LF, VT, FF and CR are still written as they are: the
    grammar allows them.
  - It writes a property name holding U+1680 (Ogham space mark) in double quotes. The grammar has U+1680 both as
    whitespace and as an identifier character, so a reader could take it for a space and read another property.
  - A geometry mixing 2D and 3D positions is refused with its own message, not the backslash one.

### Tests

- The standard's 120 text examples (109, and 11 other texts of them) read exactly as their JSON examples, in Node and
  in Chrome 156.
- Every reading rule, with each refusal's position.
- Round trips: `fromText(toText(f))` gives `f` exactly, on over 10,000 generated filters and on the spatial tests'
  filters.
- The same texts read alike by cql2-rs 0.5.6 (its known deviations listed), and once by pycql2 0.2.0 (every
  disagreement its own).
- Each new rule broken once on purpose, to show the tests catch it.

### Demo server

- `POST /collections/{id}/query` accepts `"filter-lang": "cql2-text"` with the filter as a CQL2-text string, read
  with `fromText` and the collection's queryables. Text that isn't CQL2-text is refused as `invalid-text`, with its
  position. CQL2-JSON stays the default.

## [0.10.0] - 2026-10-31

The Spatial Functions class: S_EQUALS, S_DISJOINT, S_TOUCHES, S_WITHIN, S_OVERLAPS, S_CROSSES, S_CONTAINS, in every
engine, exactly as GEOS's DE-9IM decides them.

### Added

- `evaluate`: `EvaluateOptions.spatialEngine`, an optional planar geometry engine (`SpatialEngine`: `prepare(literal)`
  returning `relate(geometry)`, the DE-9IM matrix). With one, `evaluate` accepts the Spatial Functions class; the
  package decides each relation from the matrix (Simple Features' patterns, the dimension rules), keeps NULLs and empty
  geometries from the engine, and gives NULL when the engine throws. GEOS through geos.js is recommended (README).
- `toSql` with `dialect: "postgres"`: the other relations, exact and indexed: `ST_Equals`; `ST_Touches`,
  `ST_Overlaps`, `ST_Crosses` behind `&&`; S_WITHIN and S_CONTAINS as `ST_Relate` with their patterns behind `@` and `~`
  (`ST_Within` / `ST_Contains` take PostGIS's point-in-polygon shortcut).
- `toSql` with `dialect: "duckdb"`: the other relations through the spatial extension, with the GeoParquet covering's
  comparisons first outside a NOT.
- `toSql` with `dialect: "sqlite"` and `SqlOptions.spatialite: true` (SpatiaLite loaded on the connection): the other
  relations; `sqliteFunctions.cql2_wkt` reads what SpatiaLite can't (WKB, extended WKB, empty geometries).
- S_DISJOINT everywhere, as NOT S_INTERSECTS.
- package.json `funding`; the README's "Tested versions" and "Donations & sponsoring".

### Changed

- The SQL dialects and `evaluate` no longer refuse the Spatial Functions class where they have an engine for it:
  `evaluate` with `spatialEngine`, `postgres`, `duckdb`, `sqlite` with `spatialite`.

### Tests

- The standard's Table 14 (all 26 predicates) on Natural Earth, now converted at full precision from the shapefiles
  (Table 12 unchanged).
- Every relation against GEOS: GEOS's own predicates on tricky pairs; PostGIS on the US states (demo-server); the SQL
  of each dialect against `evaluate` with GEOS on every storage form; the PostGIS version matrix (3.1–3.7, amd64 and
  arm64); DuckDB 2.0, 1.4.3 and 1.5.4; DuckDB-WASM 1.32.0 and 1.33.1 in Chrome; the suite on Node 20, 22 and 24.
- geos.js 0.1.5 as a devDependency (tests only), and in demo-server, whose GeoJSON, PostgreSQL and (with SpatiaLite)
  GeoPackage stores answer the class.

## [0.9.1] - 2026-10-31

The `postgres` dialect's S_INTERSECTS made exact on every platform and PostGIS version.

### Fixed

- `postgres`: `s_intersects` is `geom && literal AND NOT ST_Relate(geom, literal, 'FF*FF****')`, decided by GEOS's
  DE-9IM matrix. The former `NOT ST_Disjoint`, like `ST_Intersects`, goes through PostGIS's own point-in-polygon test
  from PostGIS 3.7, which on arm64 (Apple Silicon, AWS Graviton) misses points lying exactly on an edge: 109
  point-and-state pairs of the tests' literals on the US states.

### Changed

- `postgres`: a GeometryCollection literal in `s_intersects` is tested member by member (the same answer), as GEOS
  3.11's `ST_Relate` refuses collections.

### Documentation

- PostGIS: the expression indexes that make a column in another SRID (`ST_Transform(geom, 4326)`) or a geography
  column (`(geog::geometry)`) fast; GEOS 3.13 or later for columns holding GeometryCollections.

### Tests

- `npm run check:duckdb`: the DuckDB spatial suite on the newest engines (the newest `@duckdb/node-api`, and the
  engine inside the newest DuckDB-WASM), installed in a temporary folder, with what to update for each failing test.
  Not part of `npm test`, nor of publishing.

## [0.9.0] - 2026-10-31

Spatial filters, phase D: `s_intersects` in the `sqlite` (GeoPackage) and `duckdb` dialects, exact in both.

### Added

- `toSql` with `dialect: "sqlite"`: `s_intersects` (Basic Spatial Functions and Basic plus) on a geometry column
  (`format: "geometry-…"`) holding GeoPackage blobs or WKB, through `sqliteFunctions.cql2_intersects`, which runs
  `evaluate`'s own engine; the blob's header envelope rejects most rows before decoding.
- `SqlColumn.rtree`: GeoPackage's R-tree table for the column, used to find the candidates first, for a filter that
  isn't negated (negate the filter, not the SQL).
- `toSql` with `dialect: "duckdb"`: `s_intersects` with the spatial extension, as `ST_Intersects(geom, literal)`, the
  form DuckDB documents, on a `GEOMETRY` column or a `BLOB` of WKB (`TRY(ST_GeomFromWKB(…))`); exact, measured against
  `evaluate`; it uses an R-tree index on DuckDB 1.4 (DuckDB-WASM) and 2.0, also across the antimeridian.
- `SqlColumn.covering`: GeoParquet's bbox covering, as the file's `geo` metadata gives it. The `duckdb` dialect then
  compares its four fields first, which skips Parquet row groups and most rows (DuckDB doesn't use a covering by
  itself), for a filter that isn't negated. Not for a table with an R-tree index: DuckDB 2.0 fails on that query.

### Changed

- The `sqlite` and `duckdb` dialects no longer refuse the two basic spatial classes; Spatial Functions stay
  `unsupported` in every dialect.
- `duckdb`: number parameters are now text (`"0.5"`, cast to DOUBLE in the SQL); the SQL text is unchanged.

### Fixed

- `duckdb` in DuckDB-WASM (since 0.2.0): about one number in ten that needs 17 significant digits was bound one unit
  off (`0.9653517007827759` as `0.965351700782776`), so a comparison with it could select the wrong rows. Numbers are
  now bound as text, which DuckDB reads exactly.
- `evaluate`: an empty Point written as `{"type": "Point", "coordinates": []}` is empty (S_INTERSECTS false), not NULL.

### Tests

- `test/sql-spatial.test.ts`: 132 spatial filters in SQLite (GeoPackage blobs with and without the envelope, WKB,
  extended WKB, GeoPackage's R-tree) against `evaluate`; 17-digit numbers in the DuckDB differential table; the 5,705
  literals through demo-server's GeoPackage store; the browser check re-run, with and without a covering.
- `test/duckdb-spatial.ts`, run on DuckDB 2.0 and on DuckDB 1.4.3, the engine DuckDB-WASM 1.32.0 ships (a new
  devDependency, `@duckdb/node-api-1.4`): the same filters on `GEOMETRY` and `BLOB` columns, without and with a
  covering; the R-tree index's use; and canaries that fail when a DuckDB release changes what the dialect relies on.
  The timing canary only reports its ratio, and fails only with `CQL2_CANARY_TIMING=1`, so the machine's load can't
  fail a test run.

## [0.8.0] - 2026-10-31

Spatial filters, phase C: `s_intersects` in the `postgres` dialect (PostGIS), exact and using the spatial index.

### Added

- `toSql` with `dialect: "postgres"`: `s_intersects` (Basic Spatial Functions and Basic plus) as
  `geom && literal AND NOT ST_Disjoint(geom, literal)`: the box test uses the GiST index, GEOS decides exactly. Chosen
  by measurement: as fast as `ST_Intersects`, which isn't exact for a point lying exactly on an edge.
- `SqlColumn.srid`, and geometry columns by `sqlType` (`geometry`, `geometry(Point, 3857)`, `geography`) or by a
  geometry `format`; a column in another SRID is transformed to 4326.

### Changed

- The `postgres` dialect no longer refuses the two basic spatial classes; SQLite and DuckDB still do, and Spatial
  Functions stay `unsupported` in every dialect.
- README: the classes table has separate `evaluate` and `sql` columns.

### Tests

- 5,705 literals through the `postgres` dialect against `evaluate` on the US states; spatial filters in demo-server's
  four-store comparison (PostgreSQL in 4326 and in 3857).

## [0.7.0] - 2026-10-31

Spatial filters, phase B: `evaluate` tests `s_intersects` in memory.

### Added

- `evaluate`: `s_intersects` (Basic Spatial Functions and Basic plus), planar, boundaries included, heights ignored,
  with exact orientation (Shewchuk's `orient2d`, public domain, copied in), so a point exactly on an edge is decided
  as GEOS decides it. A box across the antimeridian is two boxes. A feature without a geometry, or with something that
  isn't a GeoJSON geometry, is NULL.
- `EvaluateOptions.geometryProperty` (default `"geometry"`): the property that means `feature.geometry`.

### Changed

- `evaluate` no longer refuses Basic Spatial Functions and Basic plus; Spatial Functions (`s_within` and the other
  relations) and spatial SQL stay `unsupported`.

### Tests

- The standard's Natural Earth acceptance test (Table 12): all eight counts.
- Against GEOS (through PostGIS) on the US states: 5,705 generated literals, many exactly on vertices and edges.

## [0.6.0] - 2026-10-31

Spatial filters, phase A: the three spatial classes in the types, `validate` and `text`, so a client can build,
check and send them to servers. The engines (`evaluate`, then the SQL dialects) follow in later versions.

### Added

- Basic Spatial Functions, Basic Spatial Functions with additional Spatial Literals and Spatial Functions:
  `s_intersects`, `s_equals`, `s_disjoint`, `s_touches`, `s_within`, `s_overlaps`, `s_crosses`, `s_contains`, a
  geometry property first and a geometry literal (GeoJSON) or `{ "bbox": … }` second. `CONFORMANCE.basicSpatial`,
  `basicSpatialPlus`, `spatial`; `requiredConformance` names the class each filter needs.
- `validate`: `invalid-geometry` for coordinates outside CRS84 (longitude −180…180, latitude −90…90), positions of
  other than 2 or 3 numbers, rings not closed or too short, LineStrings of one position, collections of one member or
  nested, a box of the wrong size or with its south above its north; a box across the antimeridian (west > east) and
  heights are accepted. With queryables, a spatial predicate needs a geometry queryable.
- `toText`: geometries as WKT per the grammar (`POINT Z(…)`, `MULTIPOINT((…), (…))`, `BBOX(…)` with 4 or 6 numbers);
  `textProblem` reports `mixed-dimensions`.
- `Cql2Error` code `unsupported`: `evaluate` and `toSql` refuse a spatial filter, naming the class.
- Types for geometries, `BboxLiteral`, `SpatialLiteral`, `SpatialOperator`, `SpatialPredicate`.

### Changed

- The three spatial URIs moved from `OTHER_CONFORMANCE` to `CONFORMANCE`.
- A geometry literal in a comparison is now `wrong-arguments` (CQL2 comparisons don't take geometries).
- A geometry's own GeoJSON `bbox` member is refused: CQL2's JSON Schema refuses it.

## [0.5.0] - 2026-10-31

Accent-insensitive Comparison: `ACCENTI`, so `São Paulo` matches `Sao Paulo`, in every engine.

### Added

- The class Accent-insensitive Comparison, `CONFORMANCE.accentInsensitive`: `ACCENTI` in comparisons, LIKE and IN,
  combined with `CASEI` either way (`CASEI(ACCENTI(x))`, `ACCENTI(CASEI(x))`), as the standard's grammar allows.
  Exactly the standard's rule: canonical decomposition, the nonspacing marks (Unicode 15.0.0, category Mn) removed,
  the Japanese voicing marks kept.
- Types `AccentiProperty`, `AccentiString`, `CaseiOf`, `AccentiOf`, `StringSubject`, `FoldedString`.
- `sqliteFunctions.cql2_accenti`; `postgresFunctions` also creates `cql2_accent_marks` and `cql2_accenti` (run it
  again on an existing database); `duckdbFunctions.cql2_fold_cmp` and `cql2_fold_like`.

### Changed

- `OTHER_CONFORMANCE.accentInsensitive` is now `CONFORMANCE.accentInsensitive`.
- `CaseiProperty` and `CaseiString` may wrap `ACCENTI`.
- A page importing only `ogc-cql2/evaluate` also carries the table of marks (about 1.5 kB gzipped).

## [0.4.0] - 2026-10-31

Correctness checked against more sources: CQL2-text against the standard's own text examples, and the right
conformance class for spatial literals.

### Added

- `OTHER_CONFORMANCE.basicSpatialPlus`, the class Basic Spatial Functions with additional Spatial Literals.

### Fixed

- `validate` named Basic Spatial Functions for `s_intersects` with a polygon, a line or another geometry that isn't a
  point or a box; such a literal needs `basic-spatial-functions-plus`. Three of the standard's examples are affected.

### Tests

- `toText` against the standard's text examples: for all 47 in the profile, our text and the standard's are read back
  with cql2-rs (`cql2-wasm`, a development dependency) and must give the standard's JSON.
- NaN and ±Infinity in the SQLite and DuckDB differential tables: the engines agree (NaN above every number), so
  nothing changed; recorded in `docs/architecture.md` with PostgreSQL's check.

## [0.3.0] - 2026-10-31

Type checks against a collection's queryables: a filter comparing a property with a literal of another type is
refused with an error, instead of silently matching nothing, as CQL2 permits (`/per/basic-cql2/type-casts`).

### Added

- `validate(filter, { queryables })`: the `properties` of an OGC API Features Part 3 queryables response, as it
  comes. A property that isn't one of them is `unknown-property` (a new `ProblemCode`); a literal that can't be of the
  property's type is `type-mismatch`, with a message saying what to write instead (`"5"` for a number, a string for a
  date, LIKE or CASEI on a non-string, BETWEEN on a non-number). A JSON Schema list of types (`["integer", "null"]`)
  is understood. Without `queryables`, `validate` is unchanged.
- Type `Queryable` (`type`, `format`); `SqlColumn` extends it.

### Unchanged

- `evaluate` and `toSql` still give NULL for a type mismatch: the check is at the boundary, where the queryables are
  known.

## [0.2.0] - 2026-10-31

DuckDB: the same CQL2 filters on GeoParquet and other files, in Node and in the browser (DuckDB-WASM). Tested in both:
11,050 generated filters select what `evaluate` selects in `@duckdb/node-api` 2.0.0 and in `@duckdb/duckdb-wasm`
1.32.0 (Chrome).

### Added

- `ogc-cql2/sql`: dialect `duckdb`, the same SQL for `@duckdb/node-api` and `@duckdb/duckdb-wasm`. Text in code point
  order and NFC whatever the database's default collation, instants as epoch milliseconds whatever its time zone,
  DuckDB's own case-sensitive LIKE with `ESCAPE`.
- `duckdbFunctions`: the functions the `duckdb` dialect calls (CASEI, and dates and instants held in text), with their
  DuckDB types, to register on the connection. They return 32-bit integers only, the one result type DuckDB-WASM
  passes back exactly.
- `duckdbValue`: what to SELECT for a column, so that what is served is what the SQL compares.
- Types `SqlValue` and `DuckdbFunction`.

### Changed

- `ogc-cql2/sql` is organized as one walker and one file per dialect (`src/sql/dialects/`). The `sqlite` and
  `postgres` dialects build exactly the same SQL as in 0.1.0.
- `SqlColumn.sqlType` is also read by the `duckdb` dialect (DuckDB's type names, as `DESCRIBE` gives them).
- `@duckdb/node-api` is a development dependency, for the DuckDB differential test; the package still has no runtime
  dependencies.

## [0.1.0] - 2026-10-31

The first working version: the profile Basic CQL2, Advanced Comparison Operators and Case-insensitive Comparison.

### Added

- `ogc-cql2`: the profile's CQL2-JSON types (`Cql2Filter` and one type per operator); `Cql2Error` with a stable
  `code`, a `path` and `details`; `CONFORMANCE`, the profile's conformance classes, and `OTHER_CONFORMANCE`, the
  classes named when a filter is outside the profile.
- `ogc-cql2/validate`: `validate(value, { conformance? })`, every problem with a code, a JSON Pointer and a message;
  `assertValid`; `requiredConformance`; `filterProperties`.
- `ogc-cql2/text`: `toText`, CQL2-JSON to CQL2-text following the released grammar; `textProblem`, what the text
  can't express; `isIdentifier`.
- `ogc-cql2/evaluate`: `toPredicate`, `toEvaluator` and `evaluate`, with CQL2's three-valued logic, Unicode full case
  folding for `casei`, NFC normalization for strings and code point order.
- `ogc-cql2/sql`: `toSql`, a parameterized `WHERE` clause selecting exactly what `evaluate` selects: dialect `sqlite`
  (GeoPackage's types; `sqliteFunctions` to register on the connection) and `postgres` (`postgresFunctions` to create
  once, `postgresValue` for what to select). A property that isn't a column is refused (`Cql2Error`
  `unknown-property`).
- Dates and instants are read strictly in every engine: a day must exist, seconds 00-59.
- The MIT licence, and `LICENSE-UNICODE` for the case-folding table derived from Unicode data.
- The demo is now a playground: a CQL2-JSON filter, its problems, conformance classes, CQL2-text and the sample
  features it selects, in the browser or from `demo-server`.
- `demo-server/` (not published): a Node backend answering filters through a store layer: GeoJSON files, filtered
  with `ogc-cql2/evaluate`; GeoPackage tables, filtered in SQLite; and PostgreSQL / PostGIS tables, both with
  `ogc-cql2/sql`. A kitchen-sink sample holds the same rows in all three, and they answer every generated filter alike.
- `check:imports` and `check:bundle`, run before every publish: the package has no runtime dependencies, and a page
  importing only `ogc-cql2/evaluate` bundles nothing else.

## [0.0.1] - 2026-10-30

The package's foundation, published to claim the name. No filter functions yet.

### Added

- `ogc-cql2`: `CQL2_VERSION`, the version of the standard the package implements (`"1.0.0"`, OGC 21-065r2).
- `ogc-cql2/text`: `quoteString(value)`, a string as a CQL2-text character literal, in single quotes with each quote
  doubled.
- ESM only, with no runtime dependencies. It runs in browsers and in Node 20 or later, with type declarations for each
  entry point.
- A demo page (`npm run demo`), not part of the published package.

[1.6.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v1.4.0...v1.5.0
[1.2.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v0.12.0...v1.0.0
[0.12.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v0.9.1...v0.10.0
[0.9.1]: https://github.com/felipecarrillo100/ogc-cql2/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/felipecarrillo100/ogc-cql2/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/felipecarrillo100/ogc-cql2/releases/tag/v0.1.0
[0.0.1]: https://github.com/felipecarrillo100/ogc-cql2/releases/tag/v0.0.1
