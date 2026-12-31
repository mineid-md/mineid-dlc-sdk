import { createMineidClient } from './client.js';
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

const HEADER_SKIP_BYTES = 256;

async function readArrayBufferWithProgress(res, onProgress) {
  const total = Number(res.headers.get('content-length')) || 0;
  if (!onProgress || !res.body?.getReader) {
    const ab = await res.arrayBuffer();
    if (typeof onProgress === 'function') {
      onProgress({ loaded: ab.byteLength, total: total || ab.byteLength, percent: 100 });
    }
    return ab;
  }

  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : null;
    onProgress({ loaded, total: total || null, percent });
  }

  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

async function importAesKey(keyBytes) {
  return crypto.subtle.importKey('raw', keyBytes, { name: 'AES-CBC' }, false, ['encrypt']);
}

async function processCfb8(data, keyBytes, ivBytes) {
  const key = await importAesKey(keyBytes);
  const out = new Uint8Array(data.length);
  const shift = new Uint8Array(ivBytes);
  const zeroIv = new Uint8Array(16);

  for (let i = 0; i < data.length; i++) {
    const enc = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: zeroIv }, key, shift));
    const c = data[i];
    out[i] = c ^ enc[0];
    shift.copyWithin(0, 1);
    shift[15] = c;
  }
  return out;
}

async function processSplitCfb8(rawUint8, keyString) {
  const buf = rawUint8 instanceof Uint8Array ? rawUint8 : new Uint8Array(rawUint8);
  const keyBytes = new TextEncoder().encode(String(keyString || ''));
  if (keyBytes.length !== 32) {
    throw new Error('Data paket tidak valid.');
  }
  if (buf.length === 0) return new Uint8Array(0);

  const headLen = Math.min(16, buf.length);
  const first16 = await processCfb8(buf.subarray(0, headLen), keyBytes, keyBytes.subarray(0, 16));
  if (buf.length <= 16) return first16;

  const fullB = await processCfb8(buf, keyBytes, keyBytes.subarray(16, 32));
  const out = new Uint8Array(buf.length);
  out.set(first16, 0);
  out.set(fullB.subarray(16), 16);
  return out;
}

function normalizeDownloadArgs(idOrOptions, maybeOptions) {
  if (typeof idOrOptions === 'string') {
    return { ...(maybeOptions || {}), id: idOrOptions.trim() };
  }
  return { ...(idOrOptions || {}) };
}

export async function downloadDlcBrowser(idOrOptions, maybeOptions) {
  const { id, variant, headers = {}, onProgress, JSZip } = normalizeDownloadArgs(idOrOptions, maybeOptions);
  if (!id || typeof id !== 'string') {
    throw new Error('Parameter id wajib diisi.');
  }
  if (!JSZip) {
    throw new Error('Pass class JSZip (npm install jszip) pada opsi downloadDlcBrowser.');
  }
  const client = Object.keys(headers).length > 0 ? createMineidClient({ headers }) : defaultClient;
  const spec = await client.getDirectSpec(id, { variant });
  if (!Array.isArray(spec?.files) || spec.files.length === 0) {
    throw new Error('DLC ini belum tersedia untuk diunduh.');
  }

  const dlRes = await fetch(spec.files[0].url);
  if (!dlRes.ok) throw new Error(`Gagal mengunduh file (HTTP ${dlRes.status}).`);
  const arrBuf = await readArrayBufferWithProgress(dlRes, onProgress);

  let inZip = await JSZip.loadAsync(arrBuf);
  for (let depth = 0; depth < 3; depth++) {
    const allFiles = Object.keys(inZip.files).filter((n) => !inZip.files[n].dir && !n.startsWith('__MACOSX/'));
    const hasMarker = allFiles.some((n) => {
      const b = n.replace(/\\/g, '/').split('/').pop().toLowerCase();
      return b === 'manifest.json' || b === 'contents.json' || b === 'level.dat';
    });
    if (hasMarker) break;
    const innerZips = allFiles.filter((n) => /\.zip$/i.test(n));
    if (innerZips.length === 0) break;
    const preferred =
      innerZips.find((n) => /(?:pack|world|template|behavior|resource)\d*\.zip$/i.test(n)) ||
      innerZips[0];
    try {
      const innerBuf = await inZip.files[preferred].async('arraybuffer');
      inZip = await JSZip.loadAsync(innerBuf);
    } catch {
      break;
    }
  }
  const outZip = new JSZip();

  const names = Object.keys(inZip.files).filter((n) => !inZip.files[n].dir);
  const contentsName = names.find((n) => n.split('/').pop().toLowerCase() === 'contents.json');
  const hasLevelDat = names.some((n) => n.split('/').pop().toLowerCase() === 'level.dat');
  const pathMap = new Map();

  const candidates = [
    ...(spec.keys || []).map((k) => k.key),
    spec.defaultSkinKey,
  ].filter((k, i, a) => k && a.indexOf(k) === i);

  if (contentsName) {
    const raw = await inZip.files[contentsName].async('uint8array');
    if (raw.length > HEADER_SKIP_BYTES) {
      const payload = raw.subarray(HEADER_SKIP_BYTES);
      for (const k of candidates) {
        try {
          const decoded = await processSplitCfb8(payload, k);
          const json = JSON.parse(new TextDecoder().decode(decoded).replace(/\0+$/, '').trim());
          if (Array.isArray(json.content)) {
            for (const item of json.content) {
              if (item?.path && item?.key) {
                pathMap.set(item.path.replace(/\\/g, '/').toLowerCase(), item.key);
              }
            }
            break;
          }
        } catch {
        }
      }
    }
  }

  for (const name of names) {
    const base = name.split('/').pop().toLowerCase();
    if (base === 'contents.json' || base === 'signatures.json') continue;
    let bytes = await inZip.files[name].async('uint8array');
    const norm = name.replace(/\\/g, '/').toLowerCase();
    const fk = pathMap.get(norm);
    if (fk) bytes = await processSplitCfb8(bytes, fk);
    outZip.file(name, bytes);
  }

  const ext = hasLevelDat ? 'mcworld' : /addon|mashup/i.test(spec.packType || '') ? 'mcaddon' : 'mcpack';
  const safeTitle = String(spec.title || id).replace(/[:?/\\<>|*&"]/g, '').trim().slice(0, 64) || 'MineID_DLC';
  const blob = await outZip.generateAsync({ type: 'blob' });
  return { blob, fileName: `${safeTitle}.${ext}`, ext };
}

export async function searchAndDownloadBrowser(query, options = {}) {
  const { variant, headers = {}, onProgress, JSZip, ...searchOpts } = options || {};
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) {
    throw new Error('Kata kunci pencarian wajib diisi.');
  }
  if (!JSZip) {
    throw new Error('Pass class JSZip (npm install jszip) pada opsi searchAndDownloadBrowser.');
  }
  const client = Object.keys(headers).length > 0 ? createMineidClient({ headers }) : defaultClient;
  const res = await client.searchDlc(cleanQuery, { ...searchOpts, limit: 1 });
  const item = Array.isArray(res?.data) ? res.data[0] : null;
  if (!item?.id) {
    throw new Error('DLC tidak ditemukan.');
  }
  const dl = await downloadDlcBrowser({ id: item.id, variant, headers, onProgress, JSZip });
  return { ...dl, item };
}
