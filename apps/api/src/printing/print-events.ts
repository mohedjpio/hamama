import { Injectable } from '@nestjs/common';
import { EventEmitter } from 'events';

/** In-process wake-up for a device's open stream. The job rows are the truth; this only says "look now". */
@Injectable()
export class PrintEvents {
  private readonly emitter = new EventEmitter();
  constructor() { this.emitter.setMaxListeners(0); }
  jobReady(deviceId: string, jobId: string): void { this.emitter.emit(`job:${deviceId}`, jobId); }
  subscribe(deviceId: string, fn: (jobId: string) => void): () => void {
    const key = `job:${deviceId}`;
    this.emitter.on(key, fn);
    return () => this.emitter.off(key, fn);
  }
}
