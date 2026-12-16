// Small localStorage wrapper. Storage can be missing or full, so every call is guarded.
const PREFIX = 'pup.';           // kept from the old name so saved scores carry over

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* ignore: the game still works without saving */
  }
}
