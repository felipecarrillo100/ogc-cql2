# A GeoParquet covering on an R-tree-indexed table in DuckDB (measured 2026-12-01)

`SqlColumn.covering` makes the `duckdb` dialect compare a GeoParquet 1.1 bbox covering (`bbox.xmin` and the other
three fields) before the exact spatial test. On a table that also has an R-tree index on the geometry, DuckDB 2.0.0
failed with an internal error. This note records what changed in DuckDB 2.0.1 and how it was measured.

## What failed, and why

The weekly `check:duckdb` run installs the newest `@duckdb/node-api` (2.0.1-r.1). Its canary for this case expects
the error `Failed to bind column reference … inequal types (STRUCT(…) != DOUBLE)` from DuckDB 2.0 on, and got a
result.

The cause is upstream, [duckdb-spatial #906](https://github.com/duckdb/duckdb-spatial/issues/906): when an R-tree
index scan meets a filter on a STRUCT field, the field is bound as the whole struct. PR #907 fixed it (merged
2026-11-02), and the fix is in DuckDB 2.0.1. Two related issues, #908 and #909, are open and independent (see the
DuckDB guide).

## Measurements

Node, `@duckdb/node-api` 2.0.0-r.1 and 2.0.1-r.1 (and 1.5.4-r.1 for the plans), spatial extension loaded.

- **The canary's query** (5000 points, a `bbox` struct, an R-tree index): 2.0.0 fails; 2.0.1 returns the 11 rows
  expected. Without the index both return 11.
- **98 filters, `toSql` against `evaluate` with GEOS** (700 geometries of four types, a covering and an R-tree index):
  eight relations (`s_intersects`, `s_disjoint`, `s_equals`, `s_touches`, `s_within`, `s_overlaps`, `s_crosses`,
  `s_contains`) × six literals (polygon, bbox, bbox across the antimeridian, point, line, multipolygon) × both operand
  orders, and two negated filters. On 2.0.1: no difference, no error (50 of the answers non-empty). On 2.0.0: the
  internal error for every filter except the one with the bbox across the antimeridian.
- **Plans** (`EXPLAIN`, 200 000 points, a covering and an R-tree index). A bbox: the R-tree scan on 1.5.4 and 2.0.1
  (2.0.0 fails). A bbox across the antimeridian: the R-tree scan on 1.5.4 only; 2.0.0 and 2.0.1 plan it without the
  index, and the answers are still exact. Without a covering, the R-tree scan is used on every engine, for every
  literal. The cause isn't established.

## Consequence for the dialect

None in the SQL it writes: `toSql` writes the same comparisons whatever the engine. Only the advice changes. A
covering and an R-tree index together are fine on DuckDB 1.4, 1.5 and 2.0.1 or later; 2.0.0 fails on them. The
canary now expects the failure on 2.0.0 only, so a later release that fails again is noticed.
