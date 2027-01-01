import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { reactive } from 'vue';
import SchemaForm from './SchemaForm.vue';

const fullSchema = {
  type: 'object',
  properties: {
    label: { type: 'string', title: 'Label', default: 'default-label' },
    count: {
      type: 'integer',
      title: 'Count',
      default: 3,
      minimum: 1,
      maximum: 10,
    },
    ratio: { type: 'number', minimum: 0, maximum: 1, default: 0.5 },
    active: { type: 'boolean', default: true },
    mode: { type: 'string', enum: ['fast', 'slow'], default: 'fast' },
    tags: { type: 'array', items: { type: 'string' }, default: ['a'] },
    nested: {
      type: 'object',
      title: 'Nested',
      properties: {
        inner: { type: 'string', default: 'x' },
      },
    },
  },
};

describe('SchemaForm (AC-2)', () => {
  it('shows a schema held in Vue state whose default is a list or a group', async () => {
    const wrapper = mount(SchemaForm, {
      props: {
        schema: reactive({
          type: 'object',
          properties: {
            hosts: { type: 'array', items: { type: 'string' }, default: ['a.example'] },
            budgets: {
              type: 'object',
              properties: { pages: { type: 'integer', default: 2 } },
              default: { pages: 2 },
            },
          },
        }),
        modelValue: reactive({ hosts: ['b.example'] }),
      },
    });
    await wrapper.get('[data-testid="schema-form"]').trigger('submit');
    expect(wrapper.emitted('submit')?.[0]?.[0]).toEqual({
      hosts: ['b.example'],
      budgets: { pages: 2 },
    });
  });

  it('blocks out-of-bounds numbers and submits valid JSON with defaults applied', async () => {
    const wrapper = mount(SchemaForm, {
      props: { schema: fullSchema },
      attachTo: document.body,
    });
    await flushPromises();

    const countInput = wrapper.get('[data-testid="input-count"]');
    await countInput.setValue(99);
    await wrapper.get('[data-testid="schema-submit"]').trigger('click');
    await flushPromises();

    expect(wrapper.get('[data-testid="error-count"]').text()).toContain('at most 10');
    expect(wrapper.emitted('submit')).toBeUndefined();

    await countInput.setValue(4);
    await wrapper.get('[data-testid="schema-submit"]').trigger('click');
    await flushPromises();

    const submitted = wrapper.emitted('submit')?.[0]?.[0] as Record<string, unknown>;
    expect(submitted).toMatchObject({
      label: 'default-label',
      count: 4,
      ratio: 0.5,
      active: true,
      mode: 'fast',
      tags: ['a'],
      nested: { inner: 'x' },
    });
  });
});