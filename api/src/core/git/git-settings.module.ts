import { Module } from '@nestjs/common';
import { StoreModule } from '../store/store.module';
import { GitSettingsWatch } from './git-settings-watch';

/** Apart from `GitModule`, whose imports lead back to the agent session. */
@Module({
  imports: [StoreModule],
  providers: [GitSettingsWatch],
  exports: [GitSettingsWatch],
})
export class GitSettingsModule {}
