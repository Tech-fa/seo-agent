import Ajv, { type ErrorObject } from 'ajv';
import { InstanceDomainError, InstanceErrorCode } from './instance.errors';

const ajv = new Ajv({
  allErrors: true,
  useDefaults: true,
  removeAdditional: false,
  strict: false,
});

export interface SettingsValidationIssue {
  path: string;
  message: string;
}

function formatAjvErrors(errors: ErrorObject[] | null | undefined): SettingsValidationIssue[] {
  if (!errors?.length) {
    return [{ path: '', message: 'Settings are invalid' }];
  }
  return errors.map((error) => {
    const instancePath = error.instancePath || '';
    const path =
      instancePath === ''
        ? error.params?.additionalProperty
          ? `/${String(error.params.additionalProperty)}`
          : '/'
        : instancePath.startsWith('/')
          ? instancePath
          : `/${instancePath}`;
    return { path, message: error.message ?? 'invalid' };
  });
}

function schemaWithNoAdditional(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  if (schema.additionalProperties !== undefined) {
    return schema;
  }
  return { ...schema, additionalProperties: false };
}

export function validateInstanceSettings(
  schema: Record<string, unknown> | undefined,
  settings: Record<string, unknown>,
): Record<string, unknown> {
  const base =
    schema && Object.keys(schema).length > 0
      ? schema
      : { type: 'object', properties: {}, additionalProperties: false };
  const prepared = schemaWithNoAdditional(base);
  const validate = ajv.compile(prepared);
  const data = structuredClone(settings);
  const ok = validate(data);
  if (!ok) {
    throw new InstanceDomainError(
      InstanceErrorCode.SETTINGS_INVALID,
      'Instance settings are invalid',
      { issues: formatAjvErrors(validate.errors) },
    );
  }
  return data as Record<string, unknown>;
}