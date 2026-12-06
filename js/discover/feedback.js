import { keyFor, assertScope } from '../cloud/scope.js';
export const feedbackKey = keyFor('aftercredits.recommendations.v1');
export const feedbackLimit = 400;
const validKey = (key) =>
  /^(movie|tv):[1-9]\d{0,15}$/.test(key) && Number.isSafeInteger(Number(key.split(':')[1]));
export function cleanFeedback(raw) {
  return raw?.version === 1 && Array.isArray(raw.dismissed)
    ? [...new Set(raw.dismissed.filter((k) => typeof k === 'string' && validKey(k)))].slice(
        -feedbackLimit
      )
    : [];
}
export function createFeedback({
  key = feedbackKey,
  storage = () => localStorage,
  guard = assertScope,
  locks = globalThis.navigator?.locks,
} = {}) {
  let memory = [];
  let temporary = false;
  function read() {
    guard();
    if (!temporary) {
      try {
        memory = cleanFeedback(JSON.parse(storage().getItem(key)));
      } catch {
        /* Malformed optional preferences do not affect the archive. */
      }
    }
    return new Set(memory);
  }
  async function mutate(update) {
    const task = () => {
      guard();
      memory = update([...read()]).slice(-feedbackLimit);
      try {
        storage().setItem(key, JSON.stringify({ version: 1, dismissed: memory }));
        temporary = false;
      } catch {
        temporary = true;
      }
      return !temporary;
    };
    return locks ? locks.request(key, task) : task();
  }
  return {
    read,
    dismiss: (key) => {
      if (!validKey(key)) throw Error('Invalid catalog identity.');
      return mutate((list) => [...list.filter((k) => k !== key), key]);
    },
    undo: (key) => mutate((list) => list.filter((k) => k !== key)),
    reset: () => mutate(() => []),
  };
}
