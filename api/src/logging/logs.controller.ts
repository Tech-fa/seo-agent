import { Controller, Get } from '@nestjs/common';
import { LoggingService } from './logging.service';

@Controller('logs')
export class LogsController {
  constructor(private readonly logging: LoggingService) {}

  @Get('errors')
  getErrors() {
    return { errors: this.logging.getRecentErrors() };
  }
}