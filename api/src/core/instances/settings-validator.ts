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

function withPlatformInstanceSettings(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const packProps =
    schema.properties && typeof schema.properties === 'object'
      ? (schema.properties as Record<string, unknown>)
      : {};
  return {
    ...schema,
    properties: {
      ...packProps,
      approvalModes: {
        type: 'object',
        additionalProperties: {
          type: 'string',
          enum: ['auto', 'approve'],
        },
      },
    },
  };
}

export function validateInstanceSettings(
  schema: Record<string, unknown> | undefined,
  settings: Record<string, unknown>,
): Record<string, unknown> {
  const base =
    schema && Object.keys(schema).length > 0
      ? schema
      : { type: 'object', properties: {}, additionalProperties: false };
  const prepared = schemaWithNoAdditional(withPlatformInstanceSettings(base));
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