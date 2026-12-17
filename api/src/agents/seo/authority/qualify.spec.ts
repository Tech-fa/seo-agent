import { EventsService } from '../../../core/store/events.service';
import { SqliteStore } from '../../../core/store/sqlite-store';
import { StoreService } from '../../../core/store/store.service';
import {
  evaluateDirectoryCandidate,
  recordQualifiedDirectory,
} from './directory-qualify';
import {
  evaluateUnlinkedMention,
  recordUnlinkedMention,
} from './mentions-find';

const EVIDENCE =
  'This niche directory lists hand-reviewed SaaS tools for small manufacturers and matches our audience.';

describe('directory and mention qualification (AC-2)', () => {
  it('refuses paid dofollow, exchanges, article and generic directories; accepts a reviewed directory', () => {
    const paid = evaluateDirectoryCandidate({
      url: 'https://paid.example',
      relevanceEvidence: EVIDENCE,
      editorialReviewEvidence: EVIDENCE,
      offersPaidDofollow: true,
    });
    expect(paid.ok).toBe(false);
    if (!paid.ok) {
      expect(paid.rule).toBe('paid_dofollow');
    }

    const exchange = evaluateDirectoryCandidate({
      url: 'https://swap.example',
      relevanceEvidence: EVIDENCE,
      editorialReviewEvidence: EVIDENCE,
      isLinkExchange: true,
    });
    expect(exchange.ok).toBe(false);
    if (!exchange.ok) {
      expect(exchange.rule).toBe('link_exchange');
    }

    const article = evaluateDirectoryCandidate({
      url: 'https://articles.example',
      relevanceEvidence: EVIDENCE,
      editorialReviewEvidence: EVIDENCE,
      isArticleDirectory: true,
    });
    expect(article.ok).toBe(false);
    if (!article.ok) {
      expect(article.rule).toBe('article_directory');
    }

    const generic = evaluateDirectoryCandidate({
      url: 'https://freelinks.example',
      relevanceEvidence: EVIDENCE,
      editorialReviewEvidence: EVIDENCE,
      isGenericLinkDirectory: true,
    });
    expect(generic.ok).toBe(false);
    if (!generic.ok) {
      expect(generic.rule).toBe('generic_link_directory');
    }

    const good = evaluateDirectoryCandidate({
      url: 'https://reviewed.example',
      relevanceEvidence: EVIDENCE,
      editorialReviewEvidence:
        'Editors publish inclusion guidelines and manually review each listing before approval.',
    });
    expect(good.ok).toBe(true);
  });

  it('refuses mentions without contact or when the page already links', () => {
    const noContact = evaluateUnlinkedMention({
      pageUrl: 'https://press.example/story',
      source: 'press',
      brandMentioned: true,
      hasLinkToSite: false,
      foundFromUrl: 'https://press.example/partners',
    });
    expect(noContact.ok).toBe(false);
    if (!noContact.ok) {
      expect(noContact.rule).toBe('mention_missing_contact');
    }

    const linked = evaluateUnlinkedMention({
      pageUrl: 'https://partner.example/about',
      source: 'partner',
      brandMentioned: true,
      hasLinkToSite: true,
      contactEmail: 'editor@partner.example',
      foundFromUrl: 'https://partner.example/about',
    });
    expect(linked.ok).toBe(false);
    if (!linked.ok) {
      expect(linked.rule).toBe('mention_already_linked');
    }

    const backend = new SqliteStore(':memory:');
    const store = new StoreService();
    store.attachForTests(backend);
    const events = new EventsService();
    events.attachForTests(backend);

    const saved = recordQualifiedDirectory({
      store,
      instanceId: 'inst',
      workspaceId: 'ws',
      candidate: {
        url: 'https://reviewed.example',
        relevanceEvidence: EVIDENCE,
        editorialReviewEvidence:
          'Human editors document their review standards on the submit page.',
      },
    });
    expect(saved.ok).toBe(true);

    const mention = recordUnlinkedMention({
      store,
      instanceId: 'inst',
      workspaceId: 'ws',
      mention: {
        pageUrl: 'https://blog.ref.example/post',
        source: 'referring_domain',
        brandMentioned: true,
        hasLinkToSite: false,
        contactEmail: 'hello@ref.example',
        foundFromUrl: 'https://blog.ref.example/',
      },
    });
    expect(mention.ok).toBe(true);
  });
});