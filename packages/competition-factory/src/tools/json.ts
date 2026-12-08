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
export function JSON2CSV(arrayOfJSON?: unknown, config?: unknown): string | string[][] | CSVRow[] | CSVError {
  if (config && typeof config !== 'object') return { error: INVALID_VALUES };

  // an object or nothing from here on; each option is checked below before it is used
  const options: JSON2CSVConfig = (typeof config === 'object' && config) || {};
  const { columnTransform = {} } = options;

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
    sortOrder,

    delimiter = '"',
    columnJoiner = ',',
    rowJoiner = '\r\n',
    keyJoiner = '.',
  } = options;

  if (
    !Array.isArray(arrayOfJSON) ||
    !Array.isArray(columnAccessors) ||
    (sortOrder !== undefined && sortOrder !== null && !Array.isArray(sortOrder)) ||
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
  const transforms: Record<string, string[]> = Object.assign(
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

  // a member that is not an object has no columns: it writes no row, as a missing member writes none
  const flattened = arrayOfJSON.map((obj) => flattenJSON(obj, keyJoiner)).filter((row) => row !== false);

  const transformColumns = Object.values(transforms).flat();
  // a local list: the caller's options are reused across exports and must not grow
  const accessors: string[] = includeTransformAccessors ? [...columnAccessors, ...transformColumns] : columnAccessors;

  const headerRow = flattened
    .reduce(
      // every() is always true (`|| true`): each reduction returns the aggregator; one line keeps the emitted JS as it was
      // prettier-ignore
      (aggregator: string[], row) =>
        (Object.keys(row).every((key) => (!aggregator.includes(key) && aggregator.push(key)) || true) as true) && aggregator,
      [],
    )
    .filter((key) => !accessors.length || accessors.includes(key));

  const accessorMap = Object.assign(
    {},
    ...Object.keys(transforms)
      .reverse() // so that original order is preserved when later pushed
      .map((transform) => transforms[transform].map((value) => ({ [value]: transform })).flat())
      .flat(),
  );

  // named columns lead, in the order named; the others follow in the order they were found (the sort is stable)
  const sortRank = (column: string) => {
    const rank = sortOrder ? sortOrder.indexOf(column) : -1;
    return rank < 0 ? Infinity : rank;
  };
  const sortColumns = (a: string, b: string) => {
    const [rankA, rankB] = [sortRank(a), sortRank(b)];
    if (rankA === rankB) return 0;
    return rankA < rankB ? -1 : 1;
  };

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

  Object.keys(transforms).forEach(
    (columnName) => !tranformedHeaderRow.includes(columnName) && tranformedHeaderRow.unshift(columnName),
  );

  if (typeof context === 'object')
    Object.keys(context).forEach(
      (columnName) => !tranformedHeaderRow.includes(columnName) && tranformedHeaderRow.unshift(columnName),
    );

  let mappedHeaderRow = tranformedHeaderRow.map((key) => columnMap[key] || key);

  if (onlyHeaderRow) return [mappedHeaderRow];

  // RFC 4180: a delimiter inside a quoted field is doubled, so `Robert "Bob"` stays one field
  const quoted = (text: string, quote: string) => `${quote}${text.split(quote).join(quote + quote)}${quote}`;
  // without a delimiter, only a value that would split its field or row, or holds a quote, is quoted (RFC 4180)
  const needsQuotes = (text: string) =>
    (!!columnJoiner && text.includes(columnJoiner)) ||
    (!!rowJoiner && text.includes(rowJoiner)) ||
    text.includes('"') ||
    text.includes('\n') ||
    text.includes('\r');
  const withDelimiter = (value: unknown) => {
    const text = String(value);
    if (delimiter) return quoted(text, delimiter);
    return needsQuotes(text) ? quoted(text, '"') : text;
  };
  const hasValue = (value: unknown) => value !== undefined && value !== null && value !== '';

  const columnValueCounts: number[] = [];
  const processRow = (row: Record<string, unknown>) => {
    return Object.values(
      tranformedHeaderRow.reduce<Record<string, string>>((columnsMap, columnName, columnIndex) => {
        const accessors = transforms[columnName];
        // 0 and false are values: only a missing (or empty) cell falls through to the next accessor or context
        // without an accessor that has a value there is no cell to read: the row is not read at the key "undefined"
        const valued = accessors?.find((accessor) => hasValue(row[accessor]));
        const cell = accessors?.length ? valued : columnName;
        const own = cell === undefined ? undefined : row[cell];
        const value = hasValue(own) ? own : (context?.[columnName] ?? '');

        // a values map is keyed by the text of the value it maps
        const mappedValue = valuesMap[columnName]?.[String(value)] ?? value;
        const fxValue = isFunction(functionMap[columnName]) ? functionMap[columnName](mappedValue) : mappedValue;
        columnsMap[columnName] = withDelimiter(fxValue ?? '');
        if (hasValue(fxValue)) {
          columnValueCounts[columnIndex] = (columnValueCounts[columnIndex] || 0) + 1;
        }
        return columnsMap;
      }, {}),
    );
  };

  let flattenedRows = flattened.map(processRow);

  // every header index is checked: a column never counted has no entry at the end of the sparse counts
  const indicesToRemove =
    removeEmptyColumns &&
    tranformedHeaderRow
      .map((_, index) => !columnValueCounts[index] && index)
      .filter(isNumeric)
      .reverse();

  if (indicesToRemove) {
    const purge = (row: string[]) => row.filter((_, index) => !indicesToRemove.includes(index));
    flattenedRows = flattenedRows.map(purge);
    mappedHeaderRow = purge(mappedHeaderRow);
  }

  // built from the cells, not by splitting the joined row: a value may contain the column joiner
  if (returnTransformedJSON) {
    return flattenedRows.map((row) => Object.assign({}, ...row.map((v, i) => ({ [mappedHeaderRow[i]]: v }))));
  }

  const rows = flattenedRows.map((row) => row.join(columnJoiner));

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
    // null is an object to typeof but has no keys: a nested null (a missing venue) is kept as a leaf value
    typeof obj === 'object' &&
    obj !== null &&
    Object.keys(obj).reduce((result: Record<string, unknown>, key: string) => {
      const value = (obj as Record<string, unknown>)[key];
      if (value === null || typeof value !== 'object') {
        result[path.concat(key).join(keyJoiner)] = value;
        return result;
      }
      return Object.assign(result, flattenJSON(value, keyJoiner, path.concat(key)));
    }, {})
  );
}
