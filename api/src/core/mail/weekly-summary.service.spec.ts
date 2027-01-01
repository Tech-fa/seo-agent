import { AgentsService } from '../agents/agents.service';
import { EventsService } from '../store/events.service';
import { SqliteStore } from '../store/sqlite-store';
import { StoreService } from '../store/store.service';
import { ContactsService } from './contacts.service';
import { MailController } from './mail.controller';
import { MailModule } from './mail.module';
import { MailService } from './mail.service';
import { patchPlatformMailSettings, readPlatformMailSettings } from './platform-mail-settings';
import { saveMailSettings } from './weekly-summary-schedule';
import { WeeklySummaryService } from './weekly-summary.service';

const MINUTE = 60_000;
/** A Monday, eight in the morning, local time: the default schedule. */
const MONDAY = new Date(2026, 5, 8, 8, 0);
const dayAt = (daysAfterMonday: number, hours = 8, minutes = 0) =>
  new Date(2026, 5, 8 + daysAfterMonday, hours, minutes);

function sentText(raw: string): string {
  return Buffer.from(raw, 'base64url').toString('utf8');
}

describe('weekly summary email', () => {
  let store: StoreService;
  let events: EventsService;
  let mail: MailService;
  let logError: jest.Mock;
  let getClient: jest.Mock;
  let sendRaw: jest.Mock<Promise<{ id: string }>, [string]>;
  let summary: WeeklySummaryService;

  function startApp(): WeeklySummaryService {
    return new WeeklySummaryService(
      store,
      events,
      new AgentsService(store),
      { list: () => [] },
      mail,
      { logError } as never,
    );
  }

  function turnOn(now: Date): void {
    saveMailSettings(store, { weeklySummaryEnabled: true }, now);
  }

  beforeEach(() => {
    const sqlite = new SqliteStore(':memory:');
    store = new StoreService();
    store.attachForTests(sqlite);
    events = new EventsService();
    events.attachForTests(sqlite);
    getClient = jest.fn();
    const connections = { getClient, request: (send: () => unknown) => send() };
    mail = new MailService(
      connections as never,
      store,
      events,
      new ContactsService(store, new AgentsService(store)),
    );
    sendRaw = jest.fn(async (_raw: string) => ({ id: 'm1' }));
    mail.setGmailClientForTests({ sendRaw, getProfileEmail: async () => 'me@example.com' });
    patchPlatformMailSettings(store, { connectedGoogleEmail: 'me@example.com' });
    logError = jest.fn();
    summary = startApp();
  });

  it('is off until the owner turns it on', async () => {
    await summary.sendIfDue(MONDAY);

    expect(readPlatformMailSettings(store).weeklySummaryEnabled).toBe(false);
    expect(sendRaw).not.toHaveBeenCalled();
  });

  it('stops after the owner turns it off', async () => {
    turnOn(dayAt(-1));
    saveMailSettings(store, { weeklySummaryEnabled: false }, dayAt(-1, 9));

    await summary.sendIfDue(MONDAY);

    expect(sendRaw).not.toHaveBeenCalled();
  });

  it('waits for the set time', async () => {
    turnOn(dayAt(-1));

    await summary.sendIfDue(dayAt(0, 7, 59));

    expect(sendRaw).not.toHaveBeenCalled();
  });

  it('sends at the set day and time', async () => {
    saveMailSettings(
      store,
      { weeklySummaryEnabled: true, weeklySummaryDay: 3, weeklySummaryTime: '17:30' },
      MONDAY,
    );

    await summary.sendIfDue(dayAt(2, 17, 29));
    expect(sendRaw).not.toHaveBeenCalled();
    await summary.sendIfDue(dayAt(2, 17, 30));
    expect(sendRaw).toHaveBeenCalledTimes(1);
  });

  it('waits for the set time in later weeks too', async () => {
    saveMailSettings(store, { weeklySummaryEnabled: true, weeklySummaryDay: 0 }, dayAt(5));
    await summary.sendIfDue(dayAt(6));

    await summary.sendIfDue(dayAt(13, 7, 59));

    expect(sendRaw).toHaveBeenCalledTimes(1);
  });

  it('sends one email a week, also after a restart', async () => {
    turnOn(dayAt(-1));

    await summary.sendIfDue(MONDAY);
    await summary.sendIfDue(dayAt(0, 8, 1));
    await startApp().sendIfDue(dayAt(6, 23, 59));

    expect(sendRaw).toHaveBeenCalledTimes(1);
  });

  it('sends the next email a week later', async () => {
    turnOn(dayAt(-1));

    await summary.sendIfDue(MONDAY);
    await summary.sendIfDue(dayAt(7));

    expect(sendRaw).toHaveBeenCalledTimes(2);
  });

  it('sends a missed email as soon as the laptop is awake', async () => {
    turnOn(dayAt(-1));

    await summary.sendIfDue(dayAt(3, 14));

    expect(sendRaw).toHaveBeenCalledTimes(1);
  });

  it('sends the next email on its normal day after a late one', async () => {
    turnOn(dayAt(-1));
    await summary.sendIfDue(dayAt(3, 14));

    await summary.sendIfDue(dayAt(7));

    expect(sendRaw).toHaveBeenCalledTimes(2);
  });

  it('sends a single email for several missed weeks', async () => {
    turnOn(dayAt(-1));

    await summary.sendIfDue(dayAt(23));
    await summary.sendIfDue(dayAt(23, 8, 1));

    expect(sendRaw).toHaveBeenCalledTimes(1);
  });

  it('covers everything since the last email', async () => {
    turnOn(dayAt(-1));
    await summary.sendIfDue(MONDAY);

    await summary.sendIfDue(dayAt(21));

    expect(sentText(sendRaw.mock.calls[1][0])).toContain('8 Jun to 29 Jun');
  });

  it('covers the week before it was turned on in the first email', async () => {
    turnOn(dayAt(-1));

    await summary.sendIfDue(MONDAY);

    expect(sentText(sendRaw.mock.calls[0][0])).toContain('31 May to 8 Jun');
  });

  it('does not go back to the last email from before it was turned off for a long time', async () => {
    turnOn(dayAt(-1));
    await summary.sendIfDue(MONDAY);
    saveMailSettings(store, { weeklySummaryEnabled: false }, dayAt(1));
    turnOn(dayAt(69));

    await summary.sendIfDue(dayAt(70));

    expect(sentText(sendRaw.mock.calls[1][0])).toContain('9 Aug to 17 Aug');
  });

  it('does not send at once when it is turned on after this week’s time', async () => {
    turnOn(dayAt(1));

    await summary.sendIfDue(dayAt(1, 8, 1));

    expect(sendRaw).not.toHaveBeenCalled();
  });

  it('does not send a second email when the day changes in a week that had one', async () => {
    turnOn(dayAt(-1));
    await summary.sendIfDue(MONDAY);

    saveMailSettings(store, { weeklySummaryDay: 3 }, dayAt(1));
    await summary.sendIfDue(dayAt(2));

    expect(sendRaw).toHaveBeenCalledTimes(1);
  });

  it('does not send at once when the new day has passed this week', async () => {
    saveMailSettings(store, { weeklySummaryEnabled: true, weeklySummaryDay: 5 }, dayAt(-1));
    saveMailSettings(store, { weeklySummaryDay: 1 }, dayAt(1));

    await summary.sendIfDue(dayAt(1, 8, 1));

    expect(sendRaw).not.toHaveBeenCalled();
  });

  it('does not send at once when the new time has passed today', async () => {
    saveMailSettings(store, { weeklySummaryEnabled: true, weeklySummaryTime: '23:00' }, dayAt(-1));
    saveMailSettings(store, { weeklySummaryTime: '11:00' }, dayAt(0, 12));

    await summary.sendIfDue(dayAt(0, 12, 1));

    expect(sendRaw).not.toHaveBeenCalled();
  });

  it('leaves out no day when the schedule changes', async () => {
    turnOn(dayAt(-1));
    await summary.sendIfDue(MONDAY);
    saveMailSettings(store, { weeklySummaryDay: 0 }, dayAt(1));
    saveMailSettings(store, { weeklySummaryTime: '09:00' }, dayAt(12));

    await summary.sendIfDue(dayAt(13, 9));

    expect(sentText(sendRaw.mock.calls[1][0])).toContain('8 Jun to 21 Jun');
  });

  it('counts a missed week by the day it was due', async () => {
    saveMailSettings(store, { weeklySummaryEnabled: true, weeklySummaryDay: 0 }, dayAt(5));
    await summary.sendIfDue(dayAt(8));

    await summary.sendIfDue(dayAt(13));

    expect(sendRaw).toHaveBeenCalledTimes(2);
  });

  it('does not send again when the clock goes back to an earlier week', async () => {
    turnOn(dayAt(-20));
    await summary.sendIfDue(MONDAY);

    await summary.sendIfDue(dayAt(-7));

    expect(sendRaw).toHaveBeenCalledTimes(1);
  });

  it('says where to open the console and how to turn the email off', async () => {
    turnOn(dayAt(-1));

    await summary.sendIfDue(MONDAY);

    expect(sentText(sendRaw.mock.calls[0][0])).toMatch(
      /Open the console: http:\/\/\S+\s+You can turn this email off under Settings/,
    );
  });

  it('runs with the app', () => {
    expect(Reflect.getMetadata('providers', MailModule)).toContain(WeeklySummaryService);
  });

  it('does not lose a due email when another mail setting is saved', async () => {
    turnOn(dayAt(-1));

    saveMailSettings(store, { mailSenderName: 'New name' }, dayAt(1));
    await summary.sendIfDue(dayAt(1, 8, 1));

    expect(sendRaw).toHaveBeenCalledTimes(1);
  });

  it('does not send twice when a check starts while the email is being sent', async () => {
    turnOn(dayAt(-1));

    await Promise.all([summary.sendIfDue(MONDAY), summary.sendIfDue(dayAt(0, 8, 1))]);

    expect(sendRaw).toHaveBeenCalledTimes(1);
  });

  it('tries again 15 minutes later when Google cannot be reached yet', async () => {
    turnOn(dayAt(-1));
    mail.setGmailClientForTests(null);
    getClient.mockRejectedValue(new Error('getaddrinfo ENOTFOUND'));
    await summary.sendIfDue(MONDAY);
    mail.setGmailClientForTests({ sendRaw, getProfileEmail: async () => null });

    await summary.sendIfDue(dayAt(0, 8, 14));
    expect(sendRaw).not.toHaveBeenCalled();
    await summary.sendIfDue(dayAt(0, 8, 15));
    expect(sendRaw).toHaveBeenCalledTimes(1);
  });

  it('logs why the email was not sent', async () => {
    turnOn(dayAt(-1));
    sendRaw.mockRejectedValue(new Error('no access'));

    await summary.sendIfDue(MONDAY);

    expect(logError).toHaveBeenCalledWith(
      'Problem with the weekly summary: no access',
      expect.any(Error),
    );
  });

  it.each([
    ['refused the email', { status: 400 }],
    ['wants fewer emails', { status: 429 }],
    ['cannot be found', { code: 'ENOTFOUND' }],
    ['cannot be found for now', { code: 'EAI_AGAIN' }],
    ['does not answer', { code: 'ECONNREFUSED' }],
  ])('tries again when Google %s', async (_what, details) => {
    turnOn(dayAt(-1));
    sendRaw.mockRejectedValueOnce(Object.assign(new Error('not sent'), details));

    await summary.sendIfDue(MONDAY);
    await summary.sendIfDue(new Date(MONDAY.getTime() + 15 * MINUTE));

    expect(sendRaw).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a server error', { status: 503 }],
    ['a time-out at Google', { status: 408 }],
    ['a broken connection', { code: 'ECONNRESET' }],
  ])('does not send again after %s, as the email may have gone out', async (_what, details) => {
    turnOn(dayAt(-1));
    sendRaw.mockRejectedValueOnce(Object.assign(new Error('unclear'), details));

    await summary.sendIfDue(MONDAY);
    await startApp().sendIfDue(dayAt(1));

    expect(sendRaw).toHaveBeenCalledTimes(1);
  });

  it('covers a week whose email may be lost again in the next one', async () => {
    turnOn(dayAt(-1));
    await summary.sendIfDue(MONDAY);
    sendRaw.mockRejectedValueOnce(Object.assign(new Error('unclear'), { status: 503 }));
    await summary.sendIfDue(dayAt(7));

    await summary.sendIfDue(dayAt(14));

    expect(sentText(sendRaw.mock.calls[2][0])).toContain('8 Jun to 22 Jun');
  });

  it('does not send again when the app fails right after Google took the email', async () => {
    turnOn(dayAt(-1));
    jest.spyOn(events, 'record').mockImplementationOnce(() => {
      throw new Error('disk full');
    });

    await summary.sendIfDue(MONDAY);
    await startApp().sendIfDue(dayAt(1));

    expect(sendRaw).toHaveBeenCalledTimes(1);
  });

  it('does not throw when the store cannot be read', async () => {
    jest.spyOn(store, 'get').mockImplementation(() => {
      throw new Error('locked');
    });

    await expect(summary.sendIfDue(MONDAY)).resolves.toBeUndefined();
  });

  it.each([
    ['the alert address', 'owner@example.com', 'To: owner@example.com'],
    ['the connected account when the alert address was emptied', '', 'To: me@example.com'],
  ])('goes to %s', async (_who, alertEmail, header) => {
    turnOn(dayAt(-1));
    patchPlatformMailSettings(store, { alertEmail });

    await summary.sendIfDue(MONDAY);

    expect(sentText(sendRaw.mock.calls[0][0])).toContain(header);
  });

  it('checks every minute while the app runs', () => {
    jest.useFakeTimers();
    const check = jest.spyOn(summary, 'sendIfDue').mockResolvedValue();

    summary.onModuleInit();
    jest.advanceTimersByTime(2 * MINUTE);
    summary.onModuleDestroy();
    jest.advanceTimersByTime(2 * MINUTE);
    jest.useRealTimers();

    expect(check).toHaveBeenCalledTimes(2);
  });

  describe('settings', () => {
    it('does not bring back the address of an account that was disconnected', () => {
      const controller = new MailController(mail, store);
      const page = controller.getSettings();
      patchPlatformMailSettings(store, { connectedGoogleEmail: undefined });

      controller.patchSettings({ ...page, mailSenderName: 'New name' });

      const saved = readPlatformMailSettings(store);
      expect(saved.mailSenderName).toBe('New name');
      expect(saved.connectedGoogleEmail).toBeUndefined();
    });

    it('stores the day and time', () => {
      const saved = new MailController(mail, store).patchSettings({
        weeklySummaryEnabled: true,
        weeklySummaryDay: 5,
        weeklySummaryTime: '18:45',
      });

      expect(saved).toMatchObject({
        weeklySummaryEnabled: true,
        weeklySummaryDay: 5,
        weeklySummaryTime: '18:45',
      });
    });

    it.each([
      { weeklySummaryEnabled: 'yes' },
      { weeklySummaryDay: 7 },
      { weeklySummaryDay: 1.5 },
      { weeklySummaryDay: '1' },
      { weeklySummaryTime: '24:00' },
      { weeklySummaryTime: '8:00' },
      { weeklySummaryTime: '008:00' },
      { weeklySummaryTime: '' },
    ])('refuses %j', (patch) => {
      const controller = new MailController(mail, store);

      expect(() => controller.patchSettings(patch as never)).toThrow(/must be/);
    });
  });
});
