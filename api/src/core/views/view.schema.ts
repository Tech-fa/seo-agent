import Ajv, { type ErrorObject } from 'ajv';
import type { IAgentsService } from '../agents/agents.service.interface';
import {
  VIEW_METRIC_OPS,
  VIEW_WIDGET_TYPES,
  type ViewValidationError,
  type ViewWriteInput,
} from './view.types';
import { isViewCollectionAllowed } from './view.collections';

const ajv = new Ajv({ allErrors: true, strict: false });

const querySchema = {
  type: 'object',
  properties: {
    collection: { type: 'string', minLength: 1 },
    filter: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          op: {
            type: 'string',
            enum: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'exists', 'in'],
          },
          value: {},
        },
        required: ['path', 'op'],
        additionalProperties: false,
      },
    },
    groupBy: { type: 'string' },
    metrics: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          op: { type: 'string', enum: VIEW_METRIC_OPS },
          field: { type: 'string' },
          weightField: { type: 'string' },
          as: { type: 'string' },
        },
        required: ['op'],
        additionalProperties: false,
      },
    },
    dateRange: {
      type: 'object',
      properties: {
        field: { type: 'string' },
        start: { type: 'string' },
        end: { type: 'string' },
      },
      required: ['field'],
      additionalProperties: false,
    },
    sort: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          direction: { type: 'string', enum: ['asc', 'desc'] },
        },
        required: ['path'],
        additionalProperties: false,
      },
    },
    limit: { type: 'integer', minimum: 1, maximum: 5000 },
  },
  required: ['collection'],
  additionalProperties: false,
} as const;

const widgetSchema = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: VIEW_WIDGET_TYPES },
    title: { type: 'string' },
    query: querySchema,
    options: { type: 'object', additionalProperties: true },
  },
  required: ['type'],
  additionalProperties: false,
} as const;

const viewWriteSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', minLength: 1 },
    title: { type: 'string', minLength: 1 },
    description: { type: 'string' },
    widgets: {
      type: 'array',
      items: widgetSchema,
    },
  },
  required: ['title', 'widgets'],
  additionalProperties: false,
} as const;

const validateStructure = ajv.compile(viewWriteSchema);

export function formatAjvErrors(errors: ErrorObject[]): ViewValidationError[] {
  return errors.map((error) => ({
    path: error.instancePath || '/',
    message: error.message ?? 'Invalid value',
  }));
}

export function validateViewStructure(
  input: unknown,
): { ok: true; value: ViewWriteInput } | { ok: false; errors: ViewValidationError[] } {
  if (!validateStructure(input)) {
    return {
      ok: false,
      errors: formatAjvErrors(validateStructure.errors ?? []),
    };
  }
  return { ok: true, value: input as ViewWriteInput };
}

export function validateViewCollections(
  view: ViewWriteInput,
  kindId: string,
  agents: IAgentsService,
): ViewValidationError[] {
  const errors: ViewValidationError[] = [];
  view.widgets.forEach((widget, index) => {
    if (widget.type === 'markdown') {
      return;
    }
    const collection = widget.query?.collection;
    if (!collection) {
      errors.push({
        path: `/widgets/${index}/query`,
        message: 'query with collection is required for this widget type',
      });
      return;
    }
    if (!isViewCollectionAllowed(collection, kindId, agents)) {
      errors.push({
        path: `/widgets/${index}/query/collection`,
        message: `Collection is not readable by views: ${collection}`,
      });
    }
  });
  return errors;
}