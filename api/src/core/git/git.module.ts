import { Module, forwardRef } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { ChangesModule } from '../changes/changes.module';
import { StoreModule } from '../store/store.module';
import { GitService } from './git.service';

@Module({
  imports: [AgentsModule, forwardRef(() => ChangesModule), StoreModule],
  providers: [GitService],
  exports: [GitService],
})
export class GitModule {}