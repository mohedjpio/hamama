import { Injectable } from '@nestjs/common';
import { EventEmitter } from 'events';

export interface NewOrderEvent {
  restaurantId: string;
  orderNumber: number;
  total: string;
  currency: string;
  customerName: string;
  type: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
  createdAt: string;
}

export interface OrderStatusEvent {
  restaurantId: string;
  orderId: string;
  orderNumber: number;
  status: string;
  type: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
}

/**
 * In-process pub/sub for order notifications. The dashboard orders page
 * subscribes over SSE; PublicOrdersService publishes after an order commits.
 * Single-instance only: with multiple API replicas behind a load balancer
 * this needs a shared broker (e.g. Redis pub/sub) - noted in PROGRESS.md.
 */
@Injectable()
export class OrderEventsService {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(0);
  }

  publishNewOrder(event: NewOrderEvent): void {
    this.emitter.emit(`new-order:${event.restaurantId}`, event);
  }

  /** Published after a status change commits; carries no customer data. */
  publishStatus(event: OrderStatusEvent): void {
    this.emitter.emit(`order-status:${event.restaurantId}`, event);
  }

  subscribeStatus(restaurantId: string, listener: (e: OrderStatusEvent) => void): () => void {
    const key = `order-status:${restaurantId}`;
    this.emitter.on(key, listener);
    return () => this.emitter.off(key, listener);
  }

  subscribe(restaurantId: string, listener: (e: NewOrderEvent) => void): () => void {
    const key = `new-order:${restaurantId}`;
    this.emitter.on(key, listener);
    return () => this.emitter.off(key, listener);
  }
}
