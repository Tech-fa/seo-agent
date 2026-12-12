import {
  Controller,
  Get,
  Headers,
  NotFoundException,
  Param,
  Post,
  Body,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { PostInstanceMessageDto } from './message.dtos';
import { InstanceStreamService } from './instance-stream.service';
import { MessagesService } from './messages.service';
import { TranscriptService } from './transcript.service';
import { InstancesService } from '../instances/instances.service';

@Controller('instances')
export class StreamController {
  constructor(
    private readonly instances: InstancesService,
    private readonly stream: InstanceStreamService,
    private readonly messages: MessagesService,
    private readonly transcript: TranscriptService,
  ) {}

  @Get(':id/stream')
  openStream(
    @Param('id') id: string,
    @Headers('last-event-id') lastEventId: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): void {
    const instance = this.instances.get(id);
    if (!instance) {
      throw new NotFoundException({
        code: 'INSTANCE_NOT_FOUND',
        message: 'Instance not found',
      });
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    this.stream.publishInstanceState(id, instance.state);

    const unsubscribe = this.stream.subscribe(id, lastEventId, (event) => {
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

  @Get(':id/transcript')
  listTranscript(@Param('id') id: string) {
    const instance = this.instances.get(id);
    if (!instance) {
      throw new NotFoundException({
        code: 'INSTANCE_NOT_FOUND',
        message: 'Instance not found',
      });
    }
    return {
      entries: this.transcript.listForInstance(id),
      queue: this.messages.getQueue(id),
    };
  }

  @Post(':id/messages')
  postMessage(@Param('id') id: string, @Body() body: PostInstanceMessageDto) {
    return this.messages.send(id, {
      text: body.text,
      cancelPass: body.cancelPass,
    });
  }
}