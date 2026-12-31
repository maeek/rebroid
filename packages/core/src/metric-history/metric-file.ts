import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { hostMetricColumns, hostMetricTable } from "../host-metrics/host-usage";
import {
  containerMetricColumns,
  containerMetricTable,
} from "./container-usage";
import {
  machineMetricColumns,
  machineMetricTable,
  machineSubjectTable,
} from "./machine-usage";
import type { MetricDatabase } from "./metric-samples";

/** Makes the table, or adds the columns that an earlier version did not have. */
const prepare = (
  database: DatabaseSync,
  table: string,
  columns: readonly string[],
  { subject, value } = { subject: "text", value: "real" },
) => {
  database.exec(
    `CREATE TABLE IF NOT EXISTS ${table} (
       subject ${subject} NOT NULL,
       at integer NOT NULL,
       PRIMARY KEY (subject, at)
     ) WITHOUT ROWID`,
  );
  const present = new Set(
    database
      .prepare(`PRAGMA table_info(${table})`)
      .all()
      .map(({ name }) => name),
  );
  for (const column of columns)
    if (!present.has(column))
      database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${value}`);
};

/** A database file for samples alone, as an agent has one. `:memory:` keeps none. */
export const openMetricFile = (
  path: string,
): MetricDatabase & { close(): void } => {
  const database = new DatabaseSync(path);
  try {
    // A power cut may lose the last samples, and never the file.
    database.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL");
    prepare(database, hostMetricTable, hostMetricColumns);
    prepare(database, containerMetricTable, containerMetricColumns);
    database.exec(
      `CREATE TABLE IF NOT EXISTS ${machineSubjectTable} (
         id integer PRIMARY KEY,
         uuid text NOT NULL UNIQUE
       )`,
    );
    prepare(database, machineMetricTable, machineMetricColumns, {
      subject: "integer",
      value: "integer",
    });
  } catch (error) {
    database.close();
    throw error;
  }
  return {
    query: async <Row>(sql: string, parameters: unknown[] = []) =>
      database.prepare(sql).all(...(parameters as SQLInputValue[])) as Row[],
    close: () => database.close(),
  };
};
