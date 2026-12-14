<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  buildDefaults,
  enumOptions,
  fieldDescription,
  fieldLabel,
  isEnumSchema,
  type JsonSchema,
  mergeWithDefaults,
  validateAgainstSchema,
} from '../lib/schema-form';

const props = defineProps<{
  schema?: JsonSchema;
  modelValue?: Record<string, unknown>;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  submit: [settings: Record<string, unknown>];
}>();

const values = ref<Record<string, unknown>>({});
const fieldErrors = ref<Record<string, string>>({});

watch(
  () => [props.schema, props.modelValue] as const,
  () => {
    values.value = mergeWithDefaults(
      props.schema,
      props.modelValue ?? buildDefaults(props.schema),
    );
    fieldErrors.value = {};
  },
  { immediate: true, deep: true },
);

const rootProperties = computed(() => {
  const properties = props.schema?.properties;
  if (properties && typeof properties === 'object') {
    return properties as Record<string, JsonSchema>;
  }
  return {};
});

function pathKey(path: string): string {
  return path;
}

function errorFor(path: string): string | undefined {
  return fieldErrors.value[pathKey(path)];
}

function setField(path: string, value: unknown): void {
  setAtPath(values.value, path, value);
}

function setAtPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const segments = path.split('.');
  let cursor: Record<string, unknown> = target;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const segment = segments[i]!;
    const next = cursor[segment];
    if (typeof next !== 'object' || next === null || Array.isArray(next)) {
      cursor[segment] = {};
    }
    cursor = cursor[segment] as Record<string, unknown>;
  }
  cursor[segments[segments.length - 1]!] = value;
}

function valueAt(path: string): unknown {
  const segments = path.split('.');
  let cursor: unknown = values.value;
  for (const segment of segments) {
    if (typeof cursor !== 'object' || cursor === null || Array.isArray(cursor)) {
      return undefined;
    }
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

function onSubmit(): void {
  const issues = validateAgainstSchema(props.schema, values.value);
  fieldErrors.value = {};
  for (const issue of issues) {
    fieldErrors.value[issue.path] = issue.message;
  }
  if (issues.length > 0) {
    return;
  }
  emit('submit', JSON.parse(JSON.stringify(values.value)) as Record<string, unknown>);
}

function schemaType(schema: JsonSchema): string | undefined {
  return typeof schema.type === 'string' ? schema.type : undefined;
}

function arrayItemType(schema: JsonSchema): string {
  const items = schema.items;
  if (items && typeof items === 'object' && !Array.isArray(items)) {
    if (Array.isArray(items.enum)) {
      return 'enum';
    }
    if (typeof items.type === 'string') {
      return items.type;
    }
  }
  return 'string';
}

function addArrayItem(path: string, schema: JsonSchema): void {
  const current = valueAt(path);
  const list = Array.isArray(current) ? [...current] : [];
  const itemType = arrayItemType(schema);
  if (itemType === 'boolean') {
    list.push(false);
  } else if (itemType === 'number' || itemType === 'integer') {
    list.push(0);
  } else if (itemType === 'enum') {
    const opts = enumOptions(schema.items as JsonSchema);
    list.push(opts[0] ?? '');
  } else {
    list.push('');
  }
  setField(path, list);
}

function removeArrayItem(path: string, index: number): void {
  const current = valueAt(path);
  if (!Array.isArray(current)) {
    return;
  }
  const list = [...current];
  list.splice(index, 1);
  setField(path, list);
}

function updateArrayItem(path: string, index: number, value: unknown): void {
  const current = valueAt(path);
  if (!Array.isArray(current)) {
    return;
  }
  const list = [...current];
  list[index] = value;
  setField(path, list);
}
</script>

<template>
  <form class="schema-form" data-testid="schema-form" @submit.prevent="onSubmit">
    <template v-for="(fieldSchema, key) in rootProperties" :key="key">
      <fieldset
        v-if="schemaType(fieldSchema) === 'object'"
        class="group"
        :data-testid="`field-${key}`"
      >
        <legend>{{ fieldLabel(fieldSchema, String(key)) }}</legend>
        <p v-if="fieldDescription(fieldSchema)" class="hint">
          {{ fieldDescription(fieldSchema) }}
        </p>
        <template
          v-for="(nestedSchema, nestedKey) in (fieldSchema.properties as Record<string, JsonSchema>)"
          :key="String(nestedKey)"
        >
          <label
            class="field"
            :data-testid="`field-${key}.${nestedKey}`"
          >
            <span>{{ fieldLabel(nestedSchema, String(nestedKey)) }}</span>
            <input
              v-if="schemaType(nestedSchema) === 'string' && !isEnumSchema(nestedSchema)"
              :value="String(valueAt(`${key}.${nestedKey}`) ?? '')"
              type="text"
              :disabled="disabled"
              @input="setField(`${key}.${nestedKey}`, ($event.target as HTMLInputElement).value)"
            />
            <select
              v-else-if="isEnumSchema(nestedSchema)"
              :value="String(valueAt(`${key}.${nestedKey}`) ?? '')"
              :disabled="disabled"
              @change="setField(`${key}.${nestedKey}`, ($event.target as HTMLSelectElement).value)"
            >
              <option v-for="opt in enumOptions(nestedSchema)" :key="opt" :value="opt">
                {{ opt }}
              </option>
            </select>
            <input
              v-else-if="schemaType(nestedSchema) === 'number' || schemaType(nestedSchema) === 'integer'"
              :value="Number(valueAt(`${key}.${nestedKey}`) ?? 0)"
              type="number"
              :step="schemaType(nestedSchema) === 'integer' ? '1' : 'any'"
              :disabled="disabled"
              @input="setField(`${key}.${nestedKey}`, Number(($event.target as HTMLInputElement).value))"
            />
            <input
              v-else-if="schemaType(nestedSchema) === 'boolean'"
              type="checkbox"
              :checked="Boolean(valueAt(`${key}.${nestedKey}`))"
              :disabled="disabled"
              @change="setField(`${key}.${nestedKey}`, ($event.target as HTMLInputElement).checked)"
            />
            <span v-if="errorFor(`${key}.${nestedKey}`)" class="error">
              {{ errorFor(`${key}.${nestedKey}`) }}
            </span>
          </label>
        </template>
      </fieldset>

      <div
        v-else-if="schemaType(fieldSchema) === 'array'"
        class="field array-field"
        :data-testid="`field-${key}`"
      >
        <span class="label">{{ fieldLabel(fieldSchema, String(key)) }}</span>
        <p v-if="fieldDescription(fieldSchema)" class="hint">
          {{ fieldDescription(fieldSchema) }}
        </p>
        <div
          v-for="(_item, index) in (valueAt(String(key)) as unknown[] | undefined) ?? []"
          :key="index"
          class="array-row"
        >
          <input
            v-if="arrayItemType(fieldSchema) === 'string'"
            :value="String((valueAt(String(key)) as unknown[])[index] ?? '')"
            type="text"
            :disabled="disabled"
            @input="updateArrayItem(String(key), index, ($event.target as HTMLInputElement).value)"
          />
          <input
            v-else-if="arrayItemType(fieldSchema) === 'number' || arrayItemType(fieldSchema) === 'integer'"
            :value="Number((valueAt(String(key)) as unknown[])[index] ?? 0)"
            type="number"
            :step="arrayItemType(fieldSchema) === 'integer' ? '1' : 'any'"
            :disabled="disabled"
            @input="updateArrayItem(String(key), index, Number(($event.target as HTMLInputElement).value))"
          />
          <select
            v-else-if="arrayItemType(fieldSchema) === 'enum'"
            :value="String((valueAt(String(key)) as unknown[])[index] ?? '')"
            :disabled="disabled"
            @change="updateArrayItem(String(key), index, ($event.target as HTMLSelectElement).value)"
          >
            <option
              v-for="opt in enumOptions(fieldSchema.items as JsonSchema)"
              :key="opt"
              :value="opt"
            >
              {{ opt }}
            </option>
          </select>
          <button
            type="button"
            class="secondary"
            :disabled="disabled"
            @click="removeArrayItem(String(key), index)"
          >
            Remove
          </button>
        </div>
        <button
          type="button"
          class="secondary"
          :disabled="disabled"
          @click="addArrayItem(String(key), fieldSchema)"
        >
          Add item
        </button>
        <span v-if="errorFor(String(key))" class="error">{{ errorFor(String(key)) }}</span>
      </div>

      <label v-else class="field" :data-testid="`field-${key}`">
        <span>{{ fieldLabel(fieldSchema, String(key)) }}</span>
        <p v-if="fieldDescription(fieldSchema)" class="hint">
          {{ fieldDescription(fieldSchema) }}
        </p>
        <input
          v-if="schemaType(fieldSchema) === 'string' && !isEnumSchema(fieldSchema)"
          :value="String(valueAt(String(key)) ?? '')"
          type="text"
          :disabled="disabled"
          @input="setField(String(key), ($event.target as HTMLInputElement).value)"
        />
        <select
          v-else-if="isEnumSchema(fieldSchema)"
          :value="String(valueAt(String(key)) ?? '')"
          :disabled="disabled"
          @change="setField(String(key), ($event.target as HTMLSelectElement).value)"
        >
          <option v-for="opt in enumOptions(fieldSchema)" :key="opt" :value="opt">
            {{ opt }}
          </option>
        </select>
        <input
          v-else-if="schemaType(fieldSchema) === 'number' || schemaType(fieldSchema) === 'integer'"
          :value="Number(valueAt(String(key)) ?? 0)"
          type="number"
          :step="schemaType(fieldSchema) === 'integer' ? '1' : 'any'"
          :data-testid="`input-${key}`"
          :disabled="disabled"
          @input="setField(String(key), Number(($event.target as HTMLInputElement).value))"
        />
        <input
          v-else-if="schemaType(fieldSchema) === 'boolean'"
          type="checkbox"
          :checked="Boolean(valueAt(String(key)))"
          :disabled="disabled"
          @change="setField(String(key), ($event.target as HTMLInputElement).checked)"
        />
        <span v-if="errorFor(String(key))" class="error" :data-testid="`error-${key}`">
          {{ errorFor(String(key)) }}
        </span>
      </label>
    </template>
    <button type="submit" class="primary" data-testid="schema-submit" :disabled="disabled">
      Save settings
    </button>
  </form>
</template>

<style scoped>
.schema-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  max-width: 32rem;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}
.group {
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  padding: 0.75rem 1rem;
}
.hint {
  margin: 0;
  color: #64748b;
  font-size: 0.875rem;
}
.error {
  color: #b91c1c;
  font-size: 0.875rem;
}
.array-row {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}
.primary {
  align-self: flex-start;
  padding: 0.5rem 1rem;
  background: #0369a1;
  color: #fff;
  border: none;
  border-radius: 0.375rem;
  cursor: pointer;
}
.secondary {
  padding: 0.25rem 0.5rem;
  border: 1px solid #cbd5e1;
  background: #fff;
  border-radius: 0.25rem;
  cursor: pointer;
}
</style>