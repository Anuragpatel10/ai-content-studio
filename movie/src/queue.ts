/**
 * Task queues. RabbitMQ when RABBITMQ_URL is set, otherwise one inside this process with the same behaviour.
 * MongoDB holds the truth: a message only says "this task is ready", and a worker must still claim it there. A lost or doubled message is harmless.
 */
import amqp from 'amqplib';
import { config } from './config.ts';
import { LANES, TaskMessage } from './contracts.ts';
import type { Lane } from './contracts.ts';
import { messageOf } from './errors.ts';

export type Handler = (m: TaskMessage) => Promise<void>;
export interface TaskQueue {
  name: string;
  publish(lane: Lane, message: TaskMessage, priority: number): Promise<void>;
  consume(lanes: readonly Lane[], handler: Handler): Promise<void>;
  /** Stop taking work and wait for what is running. */
  close(): Promise<void>;
  healthy(): boolean;
}

export class LocalQueue implements TaskQueue {
  name = 'In this process';
  private waiting = new Map<Lane, { m: TaskMessage; priority: number }[]>(LANES.map((l) => [l, []]));
  private running = new Map<Lane, number>(LANES.map((l) => [l, 0]));
  private jobs = new Set<Promise<void>>();
  private handler: Handler | null = null;
  private lanes: readonly Lane[] = [];
  private limits: () => Record<Lane, number>;
  constructor(limits = () => config.lanes) { this.limits = limits; }
  healthy() { return true; }
  async publish(lane: Lane, m: TaskMessage, priority: number) {
    const list = this.waiting.get(lane)!;
    const at = list.findIndex((x) => x.priority < priority);
    list.splice(at < 0 ? list.length : at, 0, { m, priority });
    this.next(lane);
  }
  async consume(lanes: readonly Lane[], handler: Handler) { this.lanes = lanes; this.handler = handler; for (const l of lanes) this.next(l); }
  private next(lane: Lane) {
    while (this.handler && this.lanes.includes(lane) && this.running.get(lane)! < this.limits()[lane]) {
      const item = this.waiting.get(lane)!.shift();
      if (!item) return;
      this.running.set(lane, this.running.get(lane)! + 1);
      const job: Promise<void> = this.handler(item.m).catch((e) => console.error('[movie] queue', e)).finally(() => { this.jobs.delete(job); this.running.set(lane, this.running.get(lane)! - 1); this.next(lane); });
      this.jobs.add(job);
    }
  }
  async close() { this.handler = null; await Promise.all(this.jobs); }
}

export class RabbitQueue implements TaskQueue {
  name = 'RabbitMQ';
  private url: string; private prefix: string;
  private connection: Awaited<ReturnType<typeof amqp.connect>> | null = null;
  private opening: Promise<void> | null = null;
  private sender: amqp.ConfirmChannel | null = null;
  private consumers = new Map<Lane, { channel: amqp.Channel; tag: string }>();
  private active = new Map<Lane, number>();
  private waiting: (() => void)[] = [];
  private retrying: NodeJS.Timeout | null = null;
  private jobs = new Set<Promise<void>>();
  private work: { lanes: readonly Lane[]; handler: Handler } | null = null;
  private closing = false;
  constructor(url: string, prefix = 'movie') { this.url = url; this.prefix = prefix; }
  healthy() { return !!this.connection; }
  /** Messages nobody could handle are kept here for a person to look at. A failed task is not one of them: its state is in MongoDB. */
  private get dead() { return `${this.prefix}.dead`; }
  private async bury(content: Buffer, lane: Lane, why: string) {
    console.error(`[movie] a message in ${this.queueOf(lane)} could not be handled (${why}); it is now in ${this.dead}`);
    await new Promise<void>((ok, no) => { if (!this.sender) return no(new Error('not connected')); this.sender.sendToQueue(this.dead, content, { persistent: true, headers: { lane, why: why.slice(0, 500) } }, (e) => (e ? no(e) : ok())); });
  }
  private queueOf(lane: Lane) { return `${this.prefix}.${lane}`; }
  /** Connect once, and again after the connection was lost. */
  private open() {
    if (this.connection) return Promise.resolve();
    if (this.closing) return Promise.reject(new Error('The queue is closed'));
    this.opening ??= (async () => {
      const c = await amqp.connect(this.url, { timeout: 10_000 });
      c.on('error', (e) => console.error('[movie] RabbitMQ:', messageOf(e)));
      c.on('close', () => {
        if (this.connection !== c) return;
        this.connection = null; this.sender = null; this.consumers.clear();
        this.reconnect();
      });
      try {
        const sender = await c.createConfirmChannel();
        // Without its channel the connection is of no use for sending: start over with a new one.
        sender.on('error', (e) => console.error('[movie] RabbitMQ channel:', messageOf(e)));
        sender.on('close', () => { if (this.sender === sender && !this.closing) c.close().catch(() => {}); });
        for (const l of LANES) await sender.assertQueue(this.queueOf(l), { durable: true, maxPriority: 9 });
        await sender.assertQueue(this.dead, { durable: true });
        this.sender = sender; this.connection = c;
        for (const l of this.work?.lanes ?? []) await this.listen(l);
      } catch (e) { this.connection = null; this.sender = null; this.consumers.clear(); await c.close().catch(() => {}); throw e; }
    })().finally(() => { this.opening = null; });
    return this.opening;
  }
  private reconnect(wait = 1000) {
    if (this.closing || this.retrying) return;
    this.retrying = setTimeout(() => {
      this.retrying = null;
      if (!this.closing) this.open().catch((e) => { console.error('[movie] RabbitMQ is not reachable:', messageOf(e)); this.reconnect(Math.min(30_000, wait * 2)); });
    }, wait);
    this.retrying.unref();
  }
  async publish(lane: Lane, m: TaskMessage, priority: number) {
    await this.open();
    await new Promise<void>((ok, no) => this.sender!.sendToQueue(this.queueOf(lane), Buffer.from(JSON.stringify(m)), { persistent: true, priority, contentType: 'application/json', messageId: m.taskId }, (e) => (e ? no(e) : ok())));
  }
  /** Starts listening. When RabbitMQ is down now, it keeps trying instead of failing. */
  async consume(lanes: readonly Lane[], handler: Handler) {
    this.work = { lanes, handler };
    try { if (this.connection) for (const l of lanes) await this.listen(l); else await this.open(); } catch (e) { console.error('[movie] RabbitMQ is not reachable:', messageOf(e)); this.reconnect(); }
  }
  private async listen(lane: Lane) {
    if (this.consumers.has(lane) || !this.connection) return;
    const connection = this.connection;
    const channel = await connection.createChannel();
    channel.on('error', (e) => console.error('[movie] RabbitMQ channel:', messageOf(e)));
    // RabbitMQ closes a channel by itself when a long render is not acknowledged in time. Listen again, or the lane would stand still.
    channel.on('close', () => {
      if (this.consumers.get(lane)?.channel !== channel) return;
      this.consumers.delete(lane);
      if (!this.closing && this.connection === connection) setTimeout(() => { this.listen(lane).catch(() => { connection.close().catch(() => {}); }); }, 500).unref();
    });
    await channel.assertQueue(this.queueOf(lane), { durable: true, maxPriority: 9 });
    await channel.prefetch(config.lanes[lane]);
    const { consumerTag } = await channel.consume(this.queueOf(lane), (raw) => {
      if (!raw) { channel.close().catch(() => {}); return; } // the queue was deleted
      let body: unknown = null;
      try { body = JSON.parse(raw.content.toString()); } catch { /* reported below */ }
      const parsed = TaskMessage.safeParse(body);
      // Acknowledged when done, so `prefetch` limits the lane. A copy that is delivered again is refused by the claim in MongoDB.
      const job: Promise<void> = (parsed.success ? this.slot(lane, () => this.work!.handler(parsed.data)) : this.bury(raw.content, lane, 'unreadable'))
        .catch((e) => (parsed.success ? this.bury(raw.content, lane, messageOf(e)) : undefined)).catch((e) => console.error('[movie] queue', messageOf(e))).finally(() => { this.jobs.delete(job); try { channel.ack(raw); } catch { /* the channel is gone */ } });
      this.jobs.add(job);
    });
    this.consumers.set(lane, { channel, tag: consumerTag });
  }
  /** A new channel starts with a fresh prefetch count while older jobs still run, so the limit is also kept here. */
  private async slot(lane: Lane, f: () => Promise<void>) {
    while ((this.active.get(lane) ?? 0) >= config.lanes[lane]) await new Promise<void>((ok) => this.waiting.push(ok));
    this.active.set(lane, (this.active.get(lane) ?? 0) + 1);
    try { await f(); } finally { this.active.set(lane, this.active.get(lane)! - 1); for (const ok of this.waiting.splice(0)) ok(); }
  }
  async close() {
    this.closing = true;
    if (this.retrying) clearTimeout(this.retrying);
    await this.opening?.catch(() => {});
    await Promise.all([...this.consumers.values()].map(async (c) => { try { await c.channel.cancel(c.tag); } catch { /* already closed */ } }));
    await Promise.all(this.jobs);
    const c = this.connection; this.connection = null; this.sender = null;
    try { await c?.close(); } catch { /* already closed */ }
  }
}
export const createQueue = (): TaskQueue => (config.rabbitUrl ? new RabbitQueue(config.rabbitUrl) : new LocalQueue());
