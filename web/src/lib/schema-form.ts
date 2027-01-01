export type JsonSchema = Record<string, unknown>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function schemaType(schema: JsonSchema): string | undefined {
  const type = schema.type;
  return typeof type === 'string' ? type : undefined;
}

function primitiveItemType(schema: JsonSchema): string | null {
  const items = schema.items;
  if (!isObject(items)) {
    return null;
  }
  const type = schemaType(items);
  if (type === 'string' || type === 'number' || type === 'integer' || type === 'boolean') {
    return type;
  }
  if (Array.isArray(items.enum)) {
    return 'enum';
  }
  return null;
}

export function buildDefaults(schema: JsonSchema | undefined): Record<string, unknown> {
  if (!schema || schemaType(schema) !== 'object') {
    return {};
  }
  const properties = schema.properties;
  if (!isObject(properties)) {
    return {};
  }

  const result: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(properties)) {
    if (!isObject(raw)) {
      continue;
    }
    if ('default' in raw) {
      // Not structuredClone, which refuses a schema held in Vue state.
      result[key] = JSON.parse(JSON.stringify(raw.default));
      continue;
    }
    const type = schemaType(raw);
    if (type === 'object') {
      result[key] = buildDefaults(raw);
    } else if (type === 'array') {
      result[key] = Array.isArray(raw.default) ? [...raw.default] : [];
    } else if (type === 'boolean') {
      result[key] = false;
    }
  }
  return result;
}

export function mergeWithDefaults(
  schema: JsonSchema | undefined,
  values: Record<string, unknown>,
): Record<string, unknown> {
  const defaults = buildDefaults(schema);
  return deepMerge(defaults, values);
}

function deepMerge(
  base: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (isObject(value) && isObject(out[key])) {
      out[key] = deepMerge(out[key] as Record<string, unknown>, value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export interface FieldValidationError {
  path: string;
  message: string;
}

export function validateAgainstSchema(
  schema: JsonSchema | undefined,
  values: Record<string, unknown>,
  basePath = '',
): FieldValidationError[] {
  if (!schema || schemaType(schema) !== 'object') {
    return [];
  }
  const properties = schema.properties;
  if (!isObject(properties)) {
    return [];
  }

  const errors: FieldValidationError[] = [];
  for (const [key, rawSchema] of Object.entries(properties)) {
    if (!isObject(rawSchema)) {
      continue;
    }
    const path = basePath ? `${basePath}.${key}` : key;
    const value = values[key];
    errors.push(...validateField(rawSchema, value, path));
  }
  return errors;
}

function validateField(
  schema: JsonSchema,
  value: unknown,
  path: string,
): FieldValidationError[] {
  const type = schemaType(schema);
  const errors: FieldValidationError[] = [];

  if (type === 'object') {
    if (!isObject(value)) {
      errors.push({ path, message: 'Must be an object' });
      return errors;
    }
    errors.push(...validateAgainstSchema(schema, value, path));
    return errors;
  }

  if (type === 'array') {
    if (!Array.isArray(value)) {
      errors.push({ path, message: 'Must be an array' });
      return errors;
    }
    const itemType = primitiveItemType(schema);
    value.forEach((item, index) => {
      const itemPath = `${path}[${index}]`;
      if (itemType === 'number' || itemType === 'integer') {
        errors.push(...validateNumeric(schema.items as JsonSchema, item, itemPath));
      } else if (itemType === 'enum') {
        const allowed = (schema.items as JsonSchema).enum as unknown[];
        if (!allowed.includes(item)) {
          errors.push({ path: itemPath, message: 'Invalid option' });
        }
      }
    });
    return errors;
  }

  if (type === 'number' || type === 'integer') {
    errors.push(...validateNumeric(schema, value, path));
    return errors;
  }

  if (type === 'boolean') {
    if (typeof value !== 'boolean') {
      errors.push({ path, message: 'Must be true or false' });
    }
    return errors;
  }

  if (type === 'string' || (Array.isArray(schema.enum) && !type)) {
    if (typeof value !== 'string') {
      errors.push({ path, message: 'Must be a string' });
    } else if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
      errors.push({ path, message: 'Invalid option' });
    }
    return errors;
  }

  if (Array.isArray(schema.enum)) {
    if (!schema.enum.includes(value)) {
      errors.push({ path, message: 'Invalid option' });
    }
  }

  return errors;
}

function validateNumeric(
  schema: JsonSchema,
  value: unknown,
  path: string,
): FieldValidationError[] {
  const type = schemaType(schema);
  const errors: FieldValidationError[] = [];
  if (typeof value !== 'number' || Number.isNaN(value)) {
    errors.push({ path, message: 'Must be a number' });
    return errors;
  }
  if (type === 'integer' && !Number.isInteger(value)) {
    errors.push({ path, message: 'Must be an integer' });
  }
  if (typeof schema.minimum === 'number' && value < schema.minimum) {
    errors.push({
      path,
      message: `Must be at least ${schema.minimum}`,
    });
  }
  if (typeof schema.maximum === 'number' && value > schema.maximum) {
    errors.push({
      path,
      message: `Must be at most ${schema.maximum}`,
    });
  }
  return errors;
}

export function fieldLabel(schema: JsonSchema, fallback: string): string {
  if (typeof schema.title === 'string' && schema.title.trim()) {
    return schema.title;
  }
  return fallback;
}

export function fieldDescription(schema: JsonSchema): string | undefined {
  return typeof schema.description === 'string' ? schema.description : undefined;
}

export function isEnumSchema(schema: JsonSchema): boolean {
  return Array.isArray(schema.enum);
}

export function enumOptions(schema: JsonSchema): string[] {
  return (schema.enum ?? []).map((v) => String(v));
}