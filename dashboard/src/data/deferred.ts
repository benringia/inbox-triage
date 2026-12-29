export interface Waiting {
  key: string;
  message: string;
  commit: () => unknown;
}

/**
 * Holds one decision until the person moves on, so it can be undone while they still see it. It reaches the data
 * source only then, because the server lets a draft be decided once. If the tab closes first, the draft stays pending.
 *
 * `held` lists the keys to keep out of the queue: the one waiting, and any whose commit has not finished.
 */
export function createDeferred(onChange: (waiting: Waiting | null, held: string[]) => void) {
  let waiting: Waiting | null = null;
  const saving = new Set<string>();

  const change = () => onChange(waiting, [...saving, ...(waiting ? [waiting.key] : [])]);

  const take = () => {
    const item = waiting;
    waiting = null;
    return item;
  };

  const flush = () => {
    const item = take();
    if (!item) return;
    saving.add(item.key);
    void Promise.resolve(item.commit()).finally(() => {
      saving.delete(item.key);
      change();
    });
    change();
  };

  return {
    queue: (item: Waiting) => {
      flush();
      waiting = item;
      change();
    },
    undo: () => {
      if (take()) change();
    },
    flush,
  };
}
