import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import winston from 'winston';
import DailyRotateFile from 'winston-daily-rotate-file';
import { logsDirectory, resolveAppHome } from '../config/app.config';

export interface LogErrorEntry {
  timestamp: string;
  message: string;
  stack?: string;
}

@Injectable()
export class LoggingService implements OnModuleDestroy {
  private readonly appHome = resolveAppHome();
  private readonly recentErrors: LogErrorEntry[] = [];
  private readonly maxRecent = 100;
  readonly logger: winston.Logger;

  constructor() {
    const logDir = logsDirectory(this.appHome);
    mkdirSync(logDir, { recursive: true });

    const rotate = new DailyRotateFile({
      dirname: logDir,
      filename: 'app-%DATE%.log',
      datePattern: 'YYYY-MM-DD',
      maxFiles: '14d',
      zippedArchive: false,
    });

    // Winston does not pass these on. Unhandled, a full disk would end the app.
    rotate.logStream.on('error', (error) => {
      console.error('Could not write to the log file:', error);
    });

    this.logger = winston.createLogger({
      level: 'info',
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.errors({ stack: true }),
        winston.format.json(),
      ),
      transports: [rotate],
    });
  }

  logError(message: string, error?: Error): void {
    const entry: LogErrorEntry = {
      timestamp: new Date().toISOString(),
      message,
      stack: error?.stack,
    };
    this.recentErrors.push(entry);
    if (this.recentErrors.length > this.maxRecent) {
      this.recentErrors.shift();
    }
    this.logger.error(message, { stack: error?.stack });
  }

  getRecentErrors(): LogErrorEntry[] {
    return [...this.recentErrors].reverse();
  }

  getAppHome(): string {
    return this.appHome;
  }

  getLogDirectory(): string {
    return logsDirectory(this.appHome);
  }

  getLogFilePathForToday(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return join(this.getLogDirectory(), `app-${y}-${m}-${d}.log`);
  }

  onModuleDestroy(): void {
    this.logger.close();
  }
}