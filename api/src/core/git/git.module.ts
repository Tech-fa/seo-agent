import { Module } from '@nestjs/common';
import { StoreModule } from '../store/store.module';
import { GitService } from './git.service';

@Module({
  imports: [StoreModule],
  providers: [GitService],
  exports: [GitService],
})
export class GitModule {}
