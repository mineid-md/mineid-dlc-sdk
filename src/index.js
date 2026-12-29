/**
 * mineid-dlc-sdk (Node.js)
 *
 * Client & helper unduhan untuk MineID DLC API.
 */

import { createMineidClient } from './client.js';
import { decryptArchiveBuffer } from './decrypt.js';
import { formatPrice, formatSize, formatMinecraftVersion } from './format.js';

const defaultClient = createMineidClient();

export const {
  discover,
  searchDlc,
  catalog,
  getFilters,
  getStats,
  getDlcDetail,
  getSimilarDlc,
  getDownloadInfo,
  getDirectSpec,
  listCreators,
  getCreatorDetail,
  getCreatorItems,
  getImageUrl,
} = defaultClient;

export { createMineidClient, formatPrice, formatSize, formatMinecraftVersion };

async function readResponseWithProgress(res, onProgress) {
  const total = Number(res.headers.get('content-length')) || 0;
  if (!onProgress || !res.body?.getReader) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (typeof onProgress === 'function') {
      onProgress({ loaded: buf.length, total: total || buf.length, percent: 100 });
    }
    return buf;
  }

  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = Buffer.from(value);
    chunks.push(chunk);
    loaded += chunk.length;
    const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : null;
    onProgress({ loaded, total: total || null, percent });
  }

  return Buffer.concat(chunks, loaded);
}

function normalizeDownloadArgs(idOrOptions, maybeOptions) {
  if (typeof idOrOptions === 'string') {
    return { ...(maybeOptions || {}), id: idOrOptions.trim() };
  }
  return { ...(idOrOptions || {}) };
}

/**
 * Ambil metadata dari MineID DLC API lalu unduh paket siap import (.mcpack / .mcworld / .mcaddon).
 * Mendukung `downloadDlc('UUID-DLC', opts?)` maupun `downloadDlc({ id, variant, headers, onProgress })`.
 */
export async function downloadDlc(idOrOptions, maybeOptions) {
  const { id, variant, headers = {}, onProgress } = normalizeDownloadArgs(idOrOptions, maybeOptions);
  if (!id || typeof id !== 'string') {
    throw new Error('Parameter id wajib diisi.');
  }
  const client = Object.keys(headers).length > 0 ? createMineidClient({ headers }) : defaultClient;
  const spec = await client.getDirectSpec(id, { variant });

  if (!Array.isArray(spec?.files) || spec.files.length === 0) {
    throw new Error('DLC ini belum tersedia untuk diunduh.');
  }

  const primary = spec.files[0];
  const dlRes = await fetch(primary.url, { signal: AbortSignal.timeout(120_000) });
  if (!dlRes.ok) {
    throw new Error(`Gagal mengunduh file (HTTP ${dlRes.status}).`);
  }
  const rawBuffer = await readResponseWithProgress(dlRes, onProgress);

  const { buffer, fileName, ext } = decryptArchiveBuffer(rawBuffer, {
    title: spec.title || id,
    packType: spec.packType || 'DLC',
    keys: spec.keys || [],
    defaultSkinKey: spec.defaultSkinKey || '',
  });

  return { buffer, fileName, ext };
}

/**
 * Cari DLC berdasarkan kata kunci lalu langsung unduh hasil pertama.
 */
export async function searchAndDownload(query, options = {}) {
  const { variant, headers = {}, onProgress, ...searchOpts } = options || {};
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) {
    throw new Error('Kata kunci pencarian wajib diisi.');
  }
  const client = Object.keys(headers).length > 0 ? createMineidClient({ headers }) : defaultClient;
  const res = await client.searchDlc(cleanQuery, { ...searchOpts, limit: 1 });
  const item = Array.isArray(res?.data) ? res.data[0] : null;
  if (!item?.id) {
    throw new Error('DLC tidak ditemukan.');
  }
  const dl = await downloadDlc({ id: item.id, variant, headers, onProgress });
  return { ...dl, item };
}
