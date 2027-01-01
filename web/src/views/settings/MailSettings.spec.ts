import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MailSettings from './MailSettings.vue';

const stored = {
  mailSenderName: 'Sam',
  mailOptOutLine: 'Reply "no thanks"',
  weeklySummaryEnabled: false,
  weeklySummaryDay: 1,
  weeklySummaryTime: '08:00',
};

describe('weekly summary settings', () => {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    new Response((init?.body as string) ?? JSON.stringify(stored)),
  );

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockClear();
  });

  it('asks for a day and time only when the email is on', async () => {
    const wrapper = mount(MailSettings);
    await flushPromises();
    expect(wrapper.find('select').exists()).toBe(false);

    await wrapper.find('input[type="checkbox"]').setValue(true);

    expect(wrapper.find('select').element.value).toBe('1');
    expect(wrapper.find<HTMLInputElement>('input[type="time"]').element.value).toBe('08:00');
  });

  it('saves the chosen day and time', async () => {
    const wrapper = mount(MailSettings);
    await flushPromises();
    await wrapper.find('input[type="checkbox"]').setValue(true);
    await wrapper.find('select').setValue(5);
    await wrapper.find('input[type="time"]').setValue('17:30');

    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const saved = JSON.parse(fetchMock.mock.calls[1][1]?.body as string);
    expect(saved).toMatchObject({
      weeklySummaryEnabled: true,
      weeklySummaryDay: 5,
      weeklySummaryTime: '17:30',
    });
  });
});
