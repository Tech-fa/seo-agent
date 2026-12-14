import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import MarkdownWidget from './MarkdownWidget.vue';

describe('MarkdownWidget (AC-3)', () => {
  it('strips script and onerror without executing handlers', () => {
    const alertSpy = vi.spyOn(globalThis, 'alert').mockImplementation(() => {});

    const wrapper = mount(MarkdownWidget, {
      props: {
        content:
          'Hello <script>alert(1)</script><img src="x" onerror="alert(2)"> **bold**',
      },
      attachTo: document.body,
    });

    const rendered = wrapper.find('.markdown').html().toLowerCase();
    expect(rendered).not.toContain('<script');
    expect(rendered).not.toContain('onerror');
    expect(rendered).not.toContain('<img');
    expect(rendered).toContain('<strong>bold</strong>');

    expect(alertSpy).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });
});