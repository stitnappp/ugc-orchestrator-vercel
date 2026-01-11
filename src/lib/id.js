export function newId(prefix) {
  // simple id: prefix + timestamp + random
  const rnd = Math.random().toString(16).slice(2);
  return `${prefix}_${Date.now().toString(36)}_${rnd.slice(0, 10)}`;
}
