import { Controller, Get, Headers, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { OverviewService } from './overview.service';
import { OverviewStreamService } from './overview-stream.service';

@Controller('overview')
export class OverviewController {
  constructor(
    private readonly overview: OverviewService,
    private readonly stream: OverviewStreamService,
  ) {}

  @Get()
  async getOverview() {
    return this.overview.buildOverview();
  }

  @Get('stream')
  async openStream(
    @Headers('last-event-id') lastEventId: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const snapshot = await this.overview.buildOverview();
    this.stream.publishSnapshot(snapshot.workspaces);

    const unsubscribe = this.stream.subscribe(lastEventId, (event) => {
      res.write(
        `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`,
      );
    });

    const close = () => {
      unsubscribe();
      res.end();
    };
    req.on('close', close);
  }
}