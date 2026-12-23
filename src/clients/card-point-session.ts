import { AsyncLocalStorage } from "node:async_hooks";

const session = new AsyncLocalStorage<{ hash: string | null }>();

export function cardPointSession() {
  return session.getStore();
}

export function withCardPointSession<T>(hash: string | null, work: () => T): T {
  return session.run({ hash }, work);
}
