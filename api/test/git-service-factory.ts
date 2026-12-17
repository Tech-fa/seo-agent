import type { AgentsService } from '../src/core/agents/agents.service';
import { ChangesService } from '../src/core/changes/changes.service';
import { GitService } from '../src/core/git/git.service';
import type { EventsService } from '../src/core/store/events.service';
import type { StoreService } from '../src/core/store/store.service';

/** Construct GitService with in-memory changes hook for unit and integration specs. */
export function createGitServiceForTests(
  agents: AgentsService,
  events: EventsService,
  store: StoreService,
): GitService {
  return new GitService(agents, new ChangesService(), events, store);
}