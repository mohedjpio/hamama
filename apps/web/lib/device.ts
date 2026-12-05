/**
 * The till this browser is. Shifts are one-per-till, so the id is kept in
 * localStorage: reopening the browser on the same device finds the same shift.
 */
const KEY = 'hamama_device_id';
const OK = /^[A-Za-z0-9._:-]{6,64}$/;

export function getDeviceId(): string {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && OK.test(saved)) return saved;
    const raw = globalThis.crypto?.randomUUID?.() ?? `x${Date.now()}${Math.random().toString(36).slice(2)}`;
    const id = `dev-${raw.replace(/[^A-Za-z0-9]/g, '').slice(0, 40)}`;
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    // Private mode without storage still works, it just cannot remember the till.
    return 'dev-nostorage';
  }
}
