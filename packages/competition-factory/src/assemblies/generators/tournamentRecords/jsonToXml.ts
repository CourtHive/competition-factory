/**
 * `json`'s string and number values become the tag's attributes, its objects child tags, and its arrays of one-key
 * objects child tags of child tags. Anything else is not an element: a null (or any other value) inside an array is
 * skipped, and a value that is not an object contributes no keys.
 */
export function jsonToXml({ json, tagName }: { json: unknown; tagName: string }): string {
  // a value that is not an object has no entries of its own to write (a string's are its characters, as before)
  const entries = json === null || json === undefined ? [] : Object.entries(json);
  const childArrays = entries.flatMap(([key, value]) =>
    Array.isArray(value) ? [{ key, value: value.filter(isArrayElement) }] : [],
  );
  const childObjects = entries.flatMap(([key, value]) =>
    typeof value === 'object' && !Array.isArray(value) ? [{ key, value }] : [],
  );
  const attributes = entries.flatMap(([key, value]) =>
    typeof value === 'string' || typeof value === 'number' ? [{ key, value }] : [],
  );

  return generateTag({ tagName, attributes, childArrays, childObjects });
}

/** an array's element: an object of one key, which names its tag */
function isArrayElement(value: unknown): value is XmlElement {
  return typeof value === 'object' && value !== null && Object.keys(value).length === 1;
}

type XmlElement = { [key: string]: unknown };
type TagChild = { key: string; value: unknown };

function generateTag(params: {
  tagName: string;
  attributes?: { key: string; value: string | number }[];
  childArrays?: { key: string; value: XmlElement[] }[];
  childObjects: TagChild[];
}): string {
  const { tagName, attributes = [], childArrays = [], childObjects } = params;
  const carriageReturn = '\r\n';

  const arrayChild = (v: XmlElement) => {
    const key = Object.keys(v)[0];
    const value = v[key];
    return { key, value };
  };
  const arrayValues = childArrays
    ?.map(({ key, value }) => generateTag({ tagName: key, childObjects: value.map(arrayChild) }))
    .join('\r\n');

  const childValues = childObjects
    ?.map(({ key, value }) => jsonToXml({ tagName: key, json: value ?? [] }))
    .join('\r\n');

  const attributeString = attributes?.map(({ key, value }) => `${key}="${value}"`).join(' ');
  const attributeValue = attributeString ? ` ${attributeString}` : '';

  if (tagName === 'childArray') return childValues;

  const objectsTag = childValues?.length ? `${carriageReturn}${childValues}${carriageReturn}` : '';
  const arraysTag = arrayValues?.length ? `${carriageReturn}${arrayValues}${carriageReturn}` : '';

  return `<${tagName}${attributeValue}>${objectsTag}${arraysTag}</${tagName}>`;
}
