type ProcessAccessorsArgs = {
  significantCharacters?: number;
  accessors: string[];
  value: any;
};

// A number is returned as a number unless `significantCharacters` truncates it to a string. A present 0 is a value;
// only an absent (undefined or null) attribute is skipped.
export function processAccessors({
  significantCharacters,
  accessors = [],
  value,
}: ProcessAccessorsArgs): (string | number)[] {
  const extractedValues: (string | number)[] = [];
  const accessor = accessors[0];
  if (value?.[accessor] !== undefined && value?.[accessor] !== null) {
    const remainingKeys = accessors.slice(1);
    if (Array.isArray(value[accessor])) {
      const values = value[accessor];
      values.forEach((nestedValue) => {
        const result = processAccessors({
          accessors: remainingKeys,
          significantCharacters,
          value: nestedValue,
        });
        extractedValues.push(...result);
      });
    } else {
      value = value[accessor];
      if (remainingKeys.length) {
        const result = processAccessors({
          accessors: remainingKeys,
          significantCharacters,
          value,
        });
        extractedValues.push(...result);
      } else {
        checkValue({ value });
      }
    }
  }

  function checkValue({ value }: { value: unknown }) {
    if (typeof value === 'string' || typeof value === 'number') {
      const extractedValue = significantCharacters ? String(value).slice(0, significantCharacters) : value;
      extractedValues.push(extractedValue);
    }
  }
  return extractedValues;
}
