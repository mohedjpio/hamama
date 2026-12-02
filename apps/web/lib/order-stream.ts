import { API_URL } from './api';

export interface OrderStatusEvent { orderId: string; orderNumber: number; status: string; type: 'DELIVERY' | 'PICKUP' }

/** Two-note chime made with the Web Audio API (no audio files). Returns false when audio is blocked. */
export function chime(ctx?: AudioContext): boolean {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return false;
    const c = ctx ?? new Ctx();
    [880, 1174.66].forEach((freq, i) => {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'sine'; osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, c.currentTime + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.25, c.currentTime + i * 0.18 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + i * 0.18 + 0.5);
      osc.connect(gain).connect(c.destination);
      osc.start(c.currentTime + i * 0.18); osc.stop(c.currentTime + i * 0.18 + 0.55);
    });
    if (!ctx) setTimeout(() => void c.close(), 1500);
    return c.state !== 'suspended';
  } catch { return false; }
}

/**
 * Reads the orders SSE stream with fetch (EventSource cannot send the
 * Authorization header). Calls onStatus for `order-status` events and
 * onNew for `new-order` events. Resolves when the stream ends or aborts.
 */
export async function readOrderStream(
  restaurantId: string, token: string, signal: AbortSignal,
  handlers: { onOpen?: () => void; onStatus?: (e: OrderStatusEvent) => void; onNew?: (e: { orderNumber: number; customerName?: string }) => void },
): Promise<void> {
  const res = await fetch(`${API_URL}/restaurants/${restaurantId}/orders/stream`, { headers: { authorization: `Bearer ${token}` }, signal });
  if (!res.ok || !res.body) return;
  handlers.onOpen?.();
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, sep); buf = buf.slice(sep + 2);
      const dataLine = chunk.split('\n').find((l) => l.startsWith('data:'));
      if (!dataLine) continue;
      try {
        const data = JSON.parse(dataLine.slice(5).trim());
        if (chunk.includes('event: order-status')) handlers.onStatus?.(data);
        else if (chunk.includes('event: new-order')) handlers.onNew?.(data);
      } catch { /* malformed event - ignore */ }
    }
  }
}
