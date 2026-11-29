export default async function globalTeardown(): Promise<void> {
  const server = (global as Record<string, any>).__REDIS__;
  if (server) await server.stop();
}
