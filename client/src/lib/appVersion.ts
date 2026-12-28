/** Whether version `a` ("1.2") is older than `b` ("1.10") */
export function isOlder(a: string, b: string) {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d < 0;
  }
  return false;
}

// The first version signed with the release key. Android refuses to update an older one: it has to be uninstalled
const FIRST_RELEASE_SIGNED = '1.3';

/** What a phone with `installed` has to do to get `published`: nothing, update, or uninstall and install again */
export function updateNeeded(installed: string, published: string): 'none' | 'update' | 'reinstall' {
  if (!isOlder(installed, published)) return 'none';
  return isOlder(installed, FIRST_RELEASE_SIGNED) ? 'reinstall' : 'update';
}
