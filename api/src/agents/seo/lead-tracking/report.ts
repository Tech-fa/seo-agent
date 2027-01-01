import type {
  KeyEventCheck,
  LeadActionGroup,
  LeadActionType,
  LeadTrackingReport,
} from './types';

/** Keeps the record and the finding small on a site with hundreds of addresses. */
export const MAX_ACTIONS_KEPT = 20;

const ACTION_LABELS: Record<LeadActionType, string> = {
  phone: 'phone links',
  email: 'email links',
  form: 'forms',
};

/** Events that already record a lead and may only need marking in GA4. */
const LEAD_EVENT_NAME =
  /(^|_)(lead|contact|form|submit|call|phone|tel|email|mailto|quote|book|booking|appointment|enquiry|inquiry|signup|sign_up)(_|$)/i;

/** GA4 collects these by itself; they show interest in a form, not a lead. */
const NOT_A_LEAD_EVENT = new Set(['form_start']);

const CONSENT_NOTE =
  'The agent does not add tracking code: it can need visitor consent, so this is for you or whoever looks after the site.';

/** "a", "a and b", "a, b and c". */
function list(values: string[]): string {
  return values.length < 2
    ? values.join('')
    : `${values.slice(0, -1).join(', ')} and ${values.at(-1)}`;
}

/** `formSubmit` and `form-submit` read like `form_submit`. */
function isLeadEvent(name: string): boolean {
  const plain = name.replace(/([a-z])([A-Z])/g, '$1_$2').replace(/-/g, '_');
  return LEAD_EVENT_NAME.test(plain) && !NOT_A_LEAD_EVENT.has(plain);
}

function typesIn(leadActions: LeadActionGroup[]): LeadActionType[] {
  return (['phone', 'email', 'form'] as const).filter((type) =>
    leadActions.some((action) => action.type === type),
  );
}

function howToFix(
  check: KeyEventCheck,
  leadActions: LeadActionGroup[],
): string[] {
  const steps: string[] = [];
  if (check.events.length === 0) {
    steps.push(
      `GA4 received no events of any kind, so first check that the Google tag is on the site and sends to ${check.property}.`,
    );
  }

  const ready = check.events
    .map((event) => event.name)
    .filter(isLeadEvent)
    .slice(0, 5);
  if (ready.length > 0) {
    steps.push(
      `GA4 already receives ${list(ready)}. If that is a lead, mark it as a key event in GA4 (Admin, then Events). No code is needed. It counts from then on, so this notice clears after the next one.`,
    );
  }

  const types = typesIn(leadActions);
  const triggers: Record<LeadActionType, string> = {
    phone: 'a click on a tel: link',
    email: 'a click on a mailto: link',
    form: 'a form that was sent',
  };
  steps.push(
    `Send GA4 an event, for example generate_lead, for ${list(types.map((type) => triggers[type]))}, then mark it as a key event.`,
  );
  steps.push(CONSENT_NOTE);
  return steps;
}

/**
 * Says whether the site records its leads. `leadActions` is `null` when no
 * crawl has looked for them. Pass the count when the list was cut before.
 */
export function buildLeadTrackingReport(
  check: KeyEventCheck | null,
  leadActions: LeadActionGroup[] | null,
  leadActionCount = leadActions?.length ?? 0,
): LeadTrackingReport {
  const base = {
    howToFix: [] as string[],
    leadActionCount,
    leadActions: (leadActions ?? []).slice(0, MAX_ACTIONS_KEPT),
  };

  if (!check) {
    return {
      ...base,
      status: 'not_checked',
      message:
        'There is no recent check of lead tracking. It runs once a day and needs a Google Analytics (GA4) property that the connected Google account can read.',
    };
  }
  if (!check.property) {
    return {
      ...base,
      status: 'no_property',
      message:
        'Lead tracking cannot be checked: no Google Analytics (GA4) property is linked to this site. Link one in the settings of this agent.',
    };
  }

  const window = `from ${check.windowStart} to ${check.windowEnd}`;
  if (check.keyEvents.length > 0) {
    return {
      ...base,
      status: 'tracked',
      message: `GA4 received key events ${window}: ${list(
        check.keyEvents.map((event) => `${event.name} (${event.count})`),
      )}.`,
    };
  }
  if (!leadActions) {
    return {
      ...base,
      status: 'not_crawled',
      message: `GA4 received no key events ${window}. Crawl the site to see whether it has phone links, email links or forms that should be tracked.`,
    };
  }
  if (leadActions.length === 0) {
    return {
      ...base,
      status: 'no_lead_actions',
      message: `GA4 received no key events ${window}, and the last crawl found no phone links, email links or forms.`,
    };
  }
  return {
    ...base,
    status: 'not_tracked',
    message: `This site has ${list(
      typesIn(leadActions).map((type) => ACTION_LABELS[type]),
    )}, but GA4 received no key events ${window}. Leads are not being measured, so no page can be judged by them.`,
    howToFix: howToFix(check, leadActions),
  };
}
