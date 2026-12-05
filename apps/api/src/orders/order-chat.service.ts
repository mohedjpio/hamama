import { Injectable } from '@nestjs/common';
import { ChatSide } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { RateLimitService } from '../common/rate-limit/rate-limit.service';
import { errors } from '../common/errors';

/** Abuse limits, all on the order's own thread. */
export const CHAT_MAX_LEN = 500;
export const CHAT_TOTAL_PER_ORDER = 200;
export const CHAT_PER_SENDER_HOUR = 30;
export const CHAT_MIN_GAP_MS = 2000;

/** Closed orders keep their thread readable for staff, and nothing more. */
const CLOSED: string[] = ['COMPLETED', 'CANCELLED'];

export interface ChatMessageView {
  id: string;
  side: ChatSide;
  body: string;
  at: Date;
}

export interface ChatThread {
  open: boolean;
  messages: ChatMessageView[];
  total: number;
  muted: { customer: boolean; courier: boolean };
  courier: { name: string | null; phone: string | null; photoUrl: string | null } | null;
  customerName: string | null;
}

/**
 * The per-order chat: customer, assigned courier, and staff. Text only, one
 * thread per order that survives reassignment. Nobody edits or deletes their
 * own message; staff can hide one.
 */
@Injectable()
export class OrderChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimit: RateLimitService,
    // The public route carries no restaurantId, so the token is resolved with
    // the bypass client (exactly like the guard does), and only then does the
    // work run inside that restaurant's tenant transaction.
    private readonly adminDb: AdminPrismaService,
  ) {}

  /**
   * Links never travel as links: the scheme is dropped so nothing in a bubble
   * is clickable, and control characters are stripped. Empty after that is
   * not a message.
   */
  sanitize(raw: string): string {
    const cleaned = raw
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\b(?:https?:\/\/|www\.)/gi, '')
      .replace(/[<>]/g, '')
      .replace(/[ \t]+/g, ' ')
      .trim();
    if (!cleaned) throw errors.badRequest('CHAT_EMPTY', 'A message cannot be empty');
    if (cleaned.length > CHAT_MAX_LEN) throw errors.badRequest('CHAT_TOO_LONG', `A message can be at most ${CHAT_MAX_LEN} characters`);
    return cleaned;
  }

  /** Open while a courier is assigned and the order is not finished. */
  isOpen(order: { status: string; courierUserId: string | null }): boolean {
    return !!order.courierUserId && !CLOSED.includes(order.status);
  }

  private async guardLimits(orderId: string, senderKey: string, ip?: string) {
    const gap = await this.rateLimit.allow(`chat-gap:${orderId}:${senderKey}`, 1, CHAT_MIN_GAP_MS);
    if (!gap) throw errors.badRequest('CHAT_TOO_FAST', 'One message every couple of seconds');
    const hour = await this.rateLimit.allow(`chat-hour:${orderId}:${senderKey}`, CHAT_PER_SENDER_HOUR, 3600 * 1000);
    if (!hour) throw errors.badRequest('CHAT_SENDER_LIMIT', 'Too many messages on this order. Try again later.');
    if (ip) {
      const perIp = await this.rateLimit.allow(`chat-ip:${ip}`, 20, 60 * 1000);
      if (!perIp) throw errors.tooMany();
    }
    const total = await this.prisma.client.orderChatMessage.count({ where: { orderId } });
    if (total >= CHAT_TOTAL_PER_ORDER) throw errors.badRequest('CHAT_ORDER_LIMIT', 'This conversation has reached its limit');
  }

  private async insert(orderId: string, side: ChatSide, authorUserId: string | null, body: string) {
    return this.prisma.client.orderChatMessage.create({
      data: { orderId, side, authorUserId, body },
      select: { id: true, side: true, body: true, at: true },
    });
  }

  private async threadFor(orderId: string, viewer: ChatSide): Promise<ChatThread> {
    const order = await this.prisma.client.order.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        status: true, courierUserId: true, customerName: true, restaurantId: true, courierPhone: true,
        chatCustomerMuted: true, chatCourierMuted: true,
        courier: { select: { name: true } },
      },
    });
    const messages = await this.prisma.client.orderChatMessage.findMany({
      where: { orderId, hiddenAt: null },
      orderBy: { at: 'asc' },
      take: 200,
      select: { id: true, side: true, body: true, at: true },
    });
    const total = await this.prisma.client.orderChatMessage.count({ where: { orderId } });
    return {
      open: this.isOpen(order),
      messages,
      total,
      muted: { customer: order.chatCustomerMuted, courier: order.chatCourierMuted },
      // The courier's phone reaches the customer only when he opted in.
      courier: viewer === 'CUSTOMER'
        ? await this.courierForCustomer(order.restaurantId, order.courierUserId, order.courier?.name ?? null, order.courierPhone)
        : null,
      customerName: viewer === 'CUSTOMER' ? null : order.customerName.trim().split(/\s+/)[0],
    };
  }

  /**
   * The courier's name always. His phone only when he turned sharing on
   * (default off). Falls back to the number the restaurant typed on the order
   * for couriers who have not filled their own in yet.
   */
  private async courierForCustomer(
    restaurantId: string, courierUserId: string | null, name: string | null, orderPhone: string | null,
  ) {
    if (!courierUserId) return null;
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId: courierUserId } },
      select: { sharePhone: true, phone: true, photoUrl: true },
    });
    return { name, phone: member?.sharePhone ? (member.phone ?? orderPhone) : null, photoUrl: member?.photoUrl ?? null };
  }

  /** Staff side: read the thread and write in it while the order is open. */
  async staffThread(restaurantId: string, orderId: string): Promise<ChatThread> {
    const order = await this.prisma.client.order.findFirst({ where: { id: orderId, restaurantId }, select: { id: true } });
    if (!order) throw errors.orderNotFound();
    return this.threadFor(order.id, 'STAFF');
  }

  async staffPost(restaurantId: string, orderId: string, userId: string, raw: string) {
    const order = await this.prisma.client.order.findFirst({
      where: { id: orderId, restaurantId },
      select: { id: true, status: true, courierUserId: true },
    });
    if (!order) throw errors.orderNotFound();
    if (!this.isOpen(order)) throw errors.badRequest('CHAT_CLOSED', 'This conversation is closed');
    const body = this.sanitize(raw);
    await this.guardLimits(order.id, `u:${userId}`);
    return this.insert(order.id, 'STAFF', userId, body);
  }

  /** Courier side: only his own assigned order, only while it is open. */
  async courierThread(restaurantId: string, orderId: string, courierUserId: string): Promise<ChatThread> {
    const order = await this.prisma.client.order.findFirst({
      where: { id: orderId, restaurantId, courierUserId },
      select: { id: true, status: true, courierUserId: true },
    });
    // A closed thread is not there for him either; only staff keep reading it.
    if (!order || !this.isOpen(order)) throw errors.orderNotFound();
    return this.threadFor(order.id, 'COURIER');
  }

  async courierPost(restaurantId: string, orderId: string, courierUserId: string, raw: string) {
    const order = await this.prisma.client.order.findFirst({
      where: { id: orderId, restaurantId, courierUserId },
      select: { id: true, status: true, courierUserId: true, chatCourierMuted: true },
    });
    if (!order || !this.isOpen(order)) throw errors.orderNotFound();
    if (order.chatCourierMuted) throw errors.badRequest('CHAT_MUTED', 'You cannot send messages on this order');
    const body = this.sanitize(raw);
    await this.guardLimits(order.id, `u:${courierUserId}`);
    return this.insert(order.id, 'COURIER', courierUserId, body);
  }

  /** Customer side: the order's own token is the whole credential. */
  async customerThread(token: string): Promise<ChatThread> {
    const order = await this.adminDb.order.findUnique({
      where: { chatToken: token },
      select: { id: true, restaurantId: true, status: true, courierUserId: true },
    });
    // A closed or unassigned thread is simply not there for the customer.
    if (!order || !this.isOpen(order)) throw errors.orderNotFound();
    return this.prisma.withTenant(order.restaurantId, () => this.threadFor(order.id, 'CUSTOMER'));
  }

  async customerPost(token: string, raw: string, ip: string) {
    const order = await this.adminDb.order.findUnique({
      where: { chatToken: token },
      select: { id: true, restaurantId: true, status: true, courierUserId: true, chatCustomerMuted: true },
    });
    if (!order || !this.isOpen(order)) throw errors.orderNotFound();
    if (order.chatCustomerMuted) throw errors.badRequest('CHAT_MUTED', 'The restaurant has paused this conversation');
    const body = this.sanitize(raw);
    return this.prisma.withTenant(order.restaurantId, async () => {
      await this.guardLimits(order.id, 'customer', ip);
      return this.insert(order.id, 'CUSTOMER', null, body);
    });
  }

  /** Staff can hide a message; the row stays, the thread stops showing it. */
  async hide(restaurantId: string, orderId: string, messageId: string, userId: string) {
    const order = await this.prisma.client.order.findFirst({ where: { id: orderId, restaurantId }, select: { id: true } });
    if (!order) throw errors.orderNotFound();
    const res = await this.prisma.client.orderChatMessage.updateMany({
      where: { id: messageId, orderId: order.id, hiddenAt: null },
      data: { hiddenAt: new Date(), hiddenByUserId: userId },
    });
    if (res.count === 0) throw errors.badRequest('CHAT_MESSAGE_NOT_FOUND', 'No such message on this order');
    return { hidden: true };
  }

  /** Owner or manager silences one side of an order's chat. */
  async mute(restaurantId: string, orderId: string, side: 'CUSTOMER' | 'COURIER', muted: boolean) {
    const order = await this.prisma.client.order.findFirst({ where: { id: orderId, restaurantId }, select: { id: true } });
    if (!order) throw errors.orderNotFound();
    const updated = await this.prisma.client.order.update({
      where: { id: order.id },
      data: side === 'CUSTOMER' ? { chatCustomerMuted: muted, version: { increment: 1 } } : { chatCourierMuted: muted, version: { increment: 1 } },
      select: { chatCustomerMuted: true, chatCourierMuted: true },
    });
    return { muted: { customer: updated.chatCustomerMuted, courier: updated.chatCourierMuted } };
  }

  /** Generated with the order, so the customer's browser can keep it. */
  newToken(): string {
    // 24 random bytes, url-safe; the token is the customer's whole credential.
    return randomBytes(24).toString('base64url');
  }
}
