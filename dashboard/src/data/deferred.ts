export interface Waiting {
  key: string;
  message: string;
  commit: () => void;
}

/**
 * Holds one decision for a few seconds so it can be undone. It reaches the data source only afterwards,
 * because the server lets a draft be decided once. If the tab closes first, the draft simply stays pending.
 */
export function createDeferred(delay: number, onChange: (waiting: Waiting | null) => void) {
  let waiting: Waiting | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const take = () => {
    clearTimeout(timer);
    const item = waiting;
    waiting = null;
    return item;
  };

  const flush = () => {
    const item = take();
    if (!item) return;
    item.commit();
    onChange(null);
  };

  return {
    queue: (item: Waiting) => {
      flush();
      waiting = item;
      timer = setTimeout(flush, delay);
      onChange(item);
    },
    undo: () => {
      if (take()) onChange(null);
    },
    flush,
  };
}
