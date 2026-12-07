import { isFunction } from './objects';
import { isNumeric } from './math';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

/** A column's value function; it receives the column's (mapped) value. Method syntax, so a narrower parameter fits. */
type ColumnFunction = { bivariance(value: unknown): unknown }['bivariance'];

type JSON2CSVConfig = {
  includeTransformAccessors?: boolean;
  returnTransformedJSON?: boolean;
  removeEmptyColumns?: boolean;
  includeHeaderRow?: boolean;
  onlyHeaderRow?: boolean;
  columnAccessors?: string[];
  columnTransform?: { [columnName: string]: string | string[] };
  functionMap?: { [columnName: string]: ColumnFunction };
  columnMap?: { [columnName: string]: string };
  valuesMap?: { [columnName: string]: { [value: string]: unknown } };
  context?: { [columnName: string]: unknown };
  sortOrder?: string[];
  delimiter?: string;
  columnJoiner?: string;
  rowJoiner?: string;
  keyJoiner?: string;
};
/** Neither flag that changes the result's shape: the result is the CSV text. */
type CSVTextFlags = { onlyHeaderRow?: false; returnTransformedJSON?: false };
type CSVRow = { [column: string]: string };
type CSVError = { error: typeof INVALID_VALUES };

/**
 *
 * @param {object[]} arrayOfJSON - JSON objects array
 * @param {object} config - object which configures processing (see below)
 * @returns {string} - joined by '\r\n' or specified line separator
 *
 * config {
 *  {boolean} includeTransformAccessors, // transform accessors are included with columnAccessors
 *  {string[]} columnAccessors, // [ 'includeThis', 'andThis' ]
 *  {object} columnTransform, // e.g. { 'newColumnName': ['oldColumn1', 'oldColumn2' ]}
 *  {object} columnMap, // e.g. { 'columnName': 'newColumnName' }
 *  {object} valuesMap, // e.g. { 'columnName': { 'value1': 'mappedValue' }} // useful for mapping IDs
 *  {array} sortOrder // e.g. ['columnName1', 'columnName2'] // determine order of csv columns
 *  {object} context, // attributes which are to be added to all rows { 'columnName': 'value }
 *  {string} delimiter, // defaults to '"'
 *  {string} columnJoiner, // defaults to ',' // defines how CSV columns are joined
 *  {string} rowJoiner, // defaults to '\r\n' // defines how CSV lines are joined
 *  {string} keyJoiner, // defaults to '.' // defines how flattened column names are constructed
 * }
 *
 * NOTE: `columnTransform` mapped array elements are sensitive to order and will resolve to the first matching value
 * NOTE: `columnMap` should not contain new columnName(s) that are `columnTransform` keys
 */
export function JSON2CSV(arrayOfJSON: unknown, config: JSON2CSVConfig & { onlyHeaderRow: true }): string[][] | CSVError;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function JSON2CSV(
  arrayOfJSON: unknown,
  config: JSON2CSVConfig & { returnTransformedJSON: true },
): CSVRow[] | CSVError;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function JSON2CSV(arrayOfJSON?: unknown, config?: JSON2CSVConfig & CSVTextFlags): string | CSVError;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function JSON2CSV(arrayOfJSON?: unknown, config?: unknown): string | string[][] | CSVRow[] | CSVError;
// eslint-disable-next-line no-redeclare -- overload implementation
export function JSON2CSV(arrayOfJSON?: unknown, config?): string | string[][] | CSVRow[] | CSVError {
  if (config && typeof config !== 'object') return { error: INVALID_VALUES };

  let { columnTransform = {} } = config ?? {};

  const {
    includeTransformAccessors,
    includeHeaderRow = true,
    returnTransformedJSON,
    removeEmptyColumns,
    onlyHeaderRow,

    columnAccessors = [],
    functionMap = {},
    columnMap = {},
    valuesMap = {},
    context = {},

    delimiter = '"',
    columnJoiner = ',',
    rowJoiner = '\r\n',
    keyJoiner = '.',
  } = config ?? {};

  if (
    !Array.isArray(arrayOfJSON) ||
    !Array.isArray(columnAccessors) ||
    typeof context !== 'object' ||
    typeof columnMap !== 'object' ||
    typeof columnTransform !== 'object' ||
    typeof functionMap !== 'object' ||
    typeof valuesMap !== 'object' ||
    typeof columnJoiner !== 'string' ||
    typeof rowJoiner !== 'string' ||
    typeof keyJoiner !== 'string' ||
    typeof delimiter !== 'string'
  )
    return { error: INVALID_VALUES };

  // ensure all column transformers are arrays
  columnTransform = Object.assign(
    {},
    ...Object.keys(columnTransform)
      .reverse() // reverse so that exported CSV columns are in the order as defined
      .map((key) => ({
        [key]: Array.isArray(columnTransform[key])
          ? columnTransform[key]
          : [
              // ensure transform attributes are strings
              typeof columnTransform[key] === 'string' && columnTransform[key],
            ].filter(Boolean),
      })),
  );

  const flattened = arrayOfJSON.filter(Boolean).map((obj) => flattenJSON(obj, keyJoiner));

  const transformColumns = Object.values(columnTransform).flat();
  // TODO(B10): Reusing this export configuration appends the same transform fields again.
  if (includeTransformAccessors) columnAccessors.push(...transformColumns);

  const headerRow = flattened
    .reduce(
      // every() is always true (`|| true`): each reduction returns the aggregator; one line keeps the emitted JS as it was
      // prettier-ignore
      (aggregator: string[], row) =>
        (Object.keys(row).every((key) => (!aggregator.includes(key) && aggregator.push(key)) || true) as true) && aggregator,
      [],
    )
    .filter((key) => !columnAccessors?.length || columnAccessors.includes(key));

  const accessorMap = Object.assign(
    {},
    ...Object.keys(columnTransform)
      .reverse() // so that original order is preserved when later pushed
      .map((transform) => (columnTransform[transform] as string[]).map((value) => ({ [value]: transform })).flat())
      .flat(),
  );

  const sortColumns = (a: string, b: string) =>
    !config?.sortOrder
      ? 0
      : (config.sortOrder.includes(a) &&
          config.sortOrder.includes(b) &&
          config.sortOrder.indexOf(a) - config.sortOrder.indexOf(b)) ||
        (!config.sortOrder.includes(b) && -1);

  const tranformedHeaderRow = headerRow
    .reduce((def: string[], key) => {
      const transform = accessorMap[key];
      if (transform) {
        if (!def.includes(transform)) def.push(transform);
      } else {
        def.push(key);
      }
      return def;
    }, [])
    .sort(sortColumns);

  Object.keys(columnMap).forEach(
    (columnName) => !tranformedHeaderRow.includes(columnName) && tranformedHeaderRow.unshift(columnName),
  );

  Object.keys(columnTransform).forEach(
    (columnName) => !tranformedHeaderRow.includes(columnName) && tranformedHeaderRow.unshift(columnName),
  );

  if (typeof context === 'object')
    Object.keys(context).forEach(
      (columnName) => !tranformedHeaderRow.includes(columnName) && tranformedHeaderRow.unshift(columnName),
    );

  let mappedHeaderRow = tranformedHeaderRow.map((key) => columnMap[key] || key);

  if (onlyHeaderRow) return [mappedHeaderRow];

  // TODO(B10): A quote in a player name is emitted as a bare quote inside the quoted CSV field.
  const withDelimiter = (value: unknown) => `${delimiter}${value}${delimiter}`;

  const columnValueCounts: number[] = [];
  const processRow = (row) => {
    return Object.values(
      tranformedHeaderRow.reduce<Record<string, string>>((columnsMap, columnName, columnIndex) => {
        const accessors = columnTransform[columnName];
        // TODO(B10): A score of zero is exported as an empty cell.
        const value =
          (accessors?.length ? row[accessors.find((accessor: string) => row[accessor])] : row[columnName]) ||
          context?.[columnName] ||
          '';

        const mappedValue = valuesMap[columnName]?.[value] || value;
        const fxValue = isFunction(functionMap[columnName]) ? functionMap[columnName](mappedValue) : mappedValue;
        columnsMap[columnName] = withDelimiter(fxValue);
        if (fxValue) {
          columnValueCounts[columnIndex] = (columnValueCounts[columnIndex] || 0) + 1;
        }
        return columnsMap;
      }, {}),
    );
  };

  let flattenedRows = flattened.map(processRow);

  // TODO(B10): A final empty column survives removeEmptyColumns.
  const indicesToRemove =
    removeEmptyColumns &&
    [...columnValueCounts]
      .map((count, index) => !count && index)
      .filter(isNumeric)
      .reverse();

  if (indicesToRemove) {
    const purge = (row: string[]) => row.filter((_, index) => !indicesToRemove.includes(index));
    flattenedRows = flattenedRows.map(purge);
    mappedHeaderRow = purge(mappedHeaderRow);
  }

  const rows = flattenedRows.map((row) => row.join(columnJoiner));

  if (returnTransformedJSON) {
    return rows.map((row) => {
      // TODO(B10): A comma in a venue name shifts the following values into the wrong fields.
      const columnValues = row.split(columnJoiner);
      return Object.assign({}, ...columnValues.map((v, i) => ({ [mappedHeaderRow[i]]: v })));
    });
  }

  return includeHeaderRow
    ? [mappedHeaderRow.map(withDelimiter).join(columnJoiner), ...rows].join(rowJoiner)
    : rows.join(rowJoiner);
}

/** Each leaf of `obj` keyed by its joined path; `false` when `obj` is not an object. */
export function flattenJSON(
  obj: unknown,
  keyJoiner: string = '.',
  path: string[] = [],
): Record<string, unknown> | false {
  return (
    // TODO(B10): A nested null such as a missing venue reaches Object.keys and throws.
    typeof obj === 'object' &&
    Object.keys(obj as object).reduce((result: Record<string, unknown>, key: string) => {
      if (typeof (obj as Record<string, unknown>)[key] !== 'object') {
        result[path.concat(key).join(keyJoiner)] = (obj as Record<string, unknown>)[key];
        return result;
      }
      return Object.assign(result, flattenJSON((obj as Record<string, unknown>)[key], keyJoiner, path.concat(key)));
    }, {})
  );
}
