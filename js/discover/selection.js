import { catalogKey } from './engine.js';
// A context visits each successful request once. A failed request gets one explicit retry.
// No fetch loop: one user action reserves at most two requests from at most four strategies.
export function createCatalogPool(strategies) {
  const plans = strategies.slice(0, 4).map((params) => ({ params, pages: 1 }));
  const attempted = new Map(),
    items = new Map();
  const tasks = () =>
    plans.flatMap((plan, i) =>
      Array.from({ length: plan.pages }, (_, p) => ({
        plan,
        i,
        page: p + 1,
        key: i + ':' + (p + 1),
      }))
    );
  function available(retry = false) {
    return tasks()
      .filter(
        (t) =>
          !attempted.has(t.key) ||
          (retry && attempted.get(t.key).state === 'failed' && attempted.get(t.key).tries < 2)
      )
      .sort((a, b) => a.page - b.page || a.i - b.i);
  }
  return {
    values: () => [...items.values()],
    canFetch: () => available().length > 0,
    canRetry: () => available(true).some((t) => attempted.get(t.key)?.state === 'failed'),
    async fill(fetcher, signal, { retry = false } = {}) {
      signal.throwIfAborted();
      const batch = available(retry).slice(0, 2);
      const replies = await Promise.all(
        batch.map(async (task) => {
          const prior = attempted.get(task.key);
          attempted.set(task.key, { state: 'loading', tries: (prior?.tries || 0) + 1 });
          try {
            const result = await fetcher({ ...task.plan.params, page: String(task.page) }, signal);
            signal.throwIfAborted();
            task.plan.pages = Math.min(5, result.pages);
            for (const item of result.results)
              if (!items.has(catalogKey(item)) && items.size < 400) {
                items.set(catalogKey(item), item);
              }
            // Repeated catalog pages cannot sustain a request treadmill.
            const signature = result.results.map(catalogKey).sort().join('|');
            if (!signature || signature === task.plan.signature) task.plan.pages = task.page;
            task.plan.signature = signature;
            attempted.set(task.key, { state: 'done', tries: (prior?.tries || 0) + 1 });
            return true;
          } catch (error) {
            if (signal.aborted) {
              if (prior) attempted.set(task.key, prior);
              else attempted.delete(task.key);
            } else attempted.set(task.key, { state: 'failed', tries: (prior?.tries || 0) + 1 });
            return false;
          }
        })
      );
      signal.throwIfAborted();
      return { requested: batch.length, failed: replies.filter((ok) => !ok).length };
    },
  };
}
export function remember(recent, keys, limit = 400) {
  for (const key of keys) {
    recent.delete(key);
    recent.add(key);
  }
  while (recent.size > limit) recent.delete(recent.values().next().value);
}
