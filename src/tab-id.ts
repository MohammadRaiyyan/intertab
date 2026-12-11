/**
 * Identifies this JavaScript context — a tab, an iframe or a worker — to its
 * peers. It only has to differ between contexts, so it avoids
 * `crypto.randomUUID`, which is missing on pages served over plain HTTP.
 */
export const tabId: string = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
