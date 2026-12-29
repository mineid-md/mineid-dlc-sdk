/**
 * Helper format ringan untuk tampilan metadata DLC.
 */

export function formatPrice(coins) {
  const n = Number(coins);
  if (!Number.isFinite(n) || n <= 0) return 'Gratis';
  return `${Math.round(n).toLocaleString('en-US')} Minecoins`;
}

export function formatSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${Math.round(n)} B`;
  const kb = n / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function formatMinecraftVersion(min, max) {
  const lo = String(min || '').trim();
  const hi = String(max || '').trim();
  if (lo && hi) {
    return lo === hi ? lo : `${lo} – ${hi}`;
  }
  return lo || hi || null;
}
