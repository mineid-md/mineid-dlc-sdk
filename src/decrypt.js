import crypto from 'node:crypto';
import AdmZip from 'adm-zip';

const CONTENTS_JSON_SKIP_BYTES = 256;
const DB_HEADER_MAGIC = 0x9bcfb9fc;
const LEVELDB_TABLE_MAGIC = Buffer.from([0x57, 0xfb, 0x80, 0x8b, 0x24, 0x75, 0x47, 0xdb]);

export function decryptSplitCfb8(encrypted, keyString) {
  const buf = Buffer.isBuffer(encrypted) ? encrypted : Buffer.from(encrypted);
  const key = Buffer.from(String(keyString || ''), 'utf8');
  if (key.length !== 32) {
    throw new Error(`Key harus 32 byte (AES-256), ditemukan ${key.length}`);
  }
  if (buf.length === 0) return Buffer.alloc(0);

  const cipherA = crypto.createDecipheriv('aes-256-cfb8', key, key.subarray(0, 16));
  const cipherB = crypto.createDecipheriv('aes-256-cfb8', key, key.subarray(16, 32));
  cipherA.setAutoPadding(false);
  cipherB.setAutoPadding(false);

  const headLen = Math.min(16, buf.length);
  const first16 = Buffer.concat([cipherA.update(buf.subarray(0, headLen)), cipherA.final()]);

  if (buf.length <= 16) return first16;

  const fullB = Buffer.concat([cipherB.update(buf), cipherB.final()]);
  return Buffer.concat([first16, fullB.subarray(16)]);
}

function readContentsHeaderPackUuid(raw) {
  if (!raw || raw.length <= 16) return '';
  const end = Math.min(raw.length, CONTENTS_JSON_SKIP_BYTES);
  let nul = end;
  for (let i = 16; i < end; i++) {
    if (raw[i] === 0) {
      nul = i;
      break;
    }
  }
  return raw.subarray(16, nul).toString('utf8').replace(/^\$/, '').trim().toLowerCase();
}

function buildCandidateKeys({ manifestUuid, contentsUuid, isSkinOrPersona, serverKeys = [], defaultSkinKey }) {
  const out = [];
  const add = (k) => {
    if (typeof k === 'string' && Buffer.byteLength(k, 'utf8') === 32 && !out.includes(k)) out.push(k);
  };
  const mKey = serverKeys.find((k) => String(k.manifestUuid || '').toLowerCase() === manifestUuid);
  if (mKey) add(mKey.key);
  const cKey = serverKeys.find((k) => String(k.manifestUuid || '').toLowerCase() === contentsUuid);
  if (cKey) add(cKey.key);
  if (isSkinOrPersona && defaultSkinKey) add(defaultSkinKey);
  for (const k of serverKeys) add(k.key);
  if (defaultSkinKey) add(defaultSkinKey);
  return out;
}

function patchLevelDat(data) {
  const search = Buffer.from('prid', 'utf8');
  const repl = Buffer.from('pria', 'utf8');
  const out = Buffer.from(data);
  let idx = 0;
  while ((idx = out.indexOf(search, idx)) !== -1) {
    repl.copy(out, idx);
    idx += repl.length;
  }
  return out;
}

function patchSkinsJson(data) {
  try {
    const json = JSON.parse(data.toString('utf8'));
    if (Array.isArray(json.skins)) {
      for (const s of json.skins) {
        if (s && s.type === 'paid') s.type = 'free';
      }
    }
    return Buffer.from(JSON.stringify(json), 'utf8');
  } catch {
    return data;
  }
}

function patchSkinManifestUuids(data) {
  try {
    const json = JSON.parse(data.toString('utf8'));
    if (json.header) json.header.uuid = crypto.randomUUID();
    if (Array.isArray(json.modules)) {
      for (const m of json.modules) {
        if (m) m.uuid = crypto.randomUUID();
      }
    }
    return Buffer.from(JSON.stringify(json), 'utf8');
  } catch {
    return data;
  }
}

function isValidDbPlain(baseName, plain) {
  if (baseName === 'CURRENT') {
    return plain.length >= 9 && plain.subarray(0, 16).toString('latin1').startsWith('MANIFEST-');
  }
  if (/\.ldb$|\.sst$/i.test(baseName)) {
    return plain.length >= 8 && plain.subarray(plain.length - 8).equals(LEVELDB_TABLE_MAGIC);
  }
  return true;
}

function decryptDbBuffer(relName, data, candidateKeys) {
  const base = relName.split('/').pop();
  if (!data.length || /lost/i.test(relName)) return data;
  if (data.length <= CONTENTS_JSON_SKIP_BYTES || data.readUInt32LE(4) !== DB_HEADER_MAGIC) return data;
  const payload = data.subarray(CONTENTS_JSON_SKIP_BYTES);
  for (const key of candidateKeys) {
    try {
      const plain = decryptSplitCfb8(payload, key);
      if (isValidDbPlain(base, plain)) return plain;
    } catch {
    }
  }
  return data;
}

function sanitizeFileName(raw) {
  const clean = String(raw || 'MineID_DLC')
    .replace(/[:?/\\<>|*&"]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
  return clean || 'MineID_DLC';
}

function detectExtension(packType, hasLevelDat, moduleTypes) {
  const pt = String(packType || '').toLowerCase();
  if (hasLevelDat || pt.includes('world')) return 'mcworld';
  if (moduleTypes.size > 1 || pt.includes('addon') || pt.includes('mashup')) return 'mcaddon';
  return 'mcpack';
}

function tryDecryptContentsJson(rawContents, candidateKeys) {
  if (!rawContents || rawContents.length <= CONTENTS_JSON_SKIP_BYTES) return null;
  const payload = rawContents.subarray(CONTENTS_JSON_SKIP_BYTES);
  for (const key of candidateKeys) {
    try {
      const plain = decryptSplitCfb8(payload, key);
      const text = plain.toString('utf8').replace(/\0+$/, '').trim();
      const parsed = JSON.parse(text);
      if (parsed && Array.isArray(parsed.content)) {
        return { parsed, key };
      }
    } catch {
    }
  }
  return null;
}

function unwrapInnerZipIfNeeded(zipBuffer) {
  let current = new AdmZip(Buffer.isBuffer(zipBuffer) ? zipBuffer : Buffer.from(zipBuffer));
  for (let depth = 0; depth < 3; depth++) {
    const entries = current.getEntries().filter((e) => !e.isDirectory && !e.entryName.startsWith('__MACOSX/'));
    const hasPackMarker = entries.some((e) => {
      const base = e.entryName.replace(/\\/g, '/').split('/').pop().toLowerCase();
      return base === 'manifest.json' || base === 'contents.json' || base === 'level.dat';
    });
    if (hasPackMarker) return current;
    const innerZips = entries.filter((e) => /\.zip$/i.test(e.entryName));
    if (innerZips.length === 0) return current;
    const preferred =
      innerZips.find((e) => /(?:pack|world|template|behavior|resource)\d*\.zip$/i.test(e.entryName)) ||
      innerZips[0];
    try {
      current = new AdmZip(preferred.getData());
    } catch {
      return current;
    }
  }
  return current;
}

export function decryptArchiveBuffer(zipBuffer, { title = 'MineID_DLC', packType = 'DLC', keys = [], defaultSkinKey = '' } = {}) {
  const inZip = unwrapInnerZipIfNeeded(zipBuffer);
  const outZip = new AdmZip();
  const entries = inZip.getEntries().filter((e) => !e.isDirectory);

  const normalize = (n) => n.replace(/\\/g, '/').replace(/^\/+/, '');
  const byPath = new Map(entries.map((e) => [normalize(e.entryName), e]));

  const manifestEntry = entries.find((e) => normalize(e.entryName).split('/').pop().toLowerCase() === 'manifest.json');
  const contentsEntry = entries.find((e) => normalize(e.entryName).split('/').pop().toLowerCase() === 'contents.json');
  const hasLevelDat = entries.some((e) => normalize(e.entryName).split('/').pop().toLowerCase() === 'level.dat');

  let manifestUuid = '';
  const moduleTypes = new Set();
  if (manifestEntry) {
    try {
      const mJson = JSON.parse(manifestEntry.getData().toString('utf8'));
      manifestUuid = String(mJson?.header?.uuid || mJson?.uuid || '').toLowerCase();
      for (const mod of mJson?.modules || []) {
        if (mod?.type) moduleTypes.add(String(mod.type).toLowerCase());
      }
    } catch {
    }
  }

  const isSkinOrPersona =
    moduleTypes.has('skin_pack') ||
    /skin|persona/i.test(String(packType || ''));

  const contentsRaw = contentsEntry ? contentsEntry.getData() : null;
  const contentsUuid = contentsRaw ? readContentsHeaderPackUuid(contentsRaw) : '';
  const candidateKeys = buildCandidateKeys({
    manifestUuid,
    contentsUuid,
    isSkinOrPersona,
    serverKeys: keys,
    defaultSkinKey,
  });

  const pathToKey = new Map();
  let matchedKey = null;
  if (contentsRaw) {
    const dec = tryDecryptContentsJson(contentsRaw, candidateKeys);
    if (dec) {
      matchedKey = dec.key;
      for (const item of dec.parsed.content) {
        if (item?.path && item?.key) {
          pathToKey.set(normalize(item.path).toLowerCase(), String(item.key));
        }
      }
    }
  }

  const basePrefix = manifestEntry
    ? normalize(manifestEntry.entryName).slice(0, -'manifest.json'.length)
    : '';

  for (const [normName, entry] of byPath.entries()) {
    if (normName.startsWith('__MACOSX/')) continue;
    const rel = basePrefix && normName.startsWith(basePrefix) ? normName.slice(basePrefix.length) : normName;
    const baseName = rel.split('/').pop();
    if (/^contents\.json$/i.test(baseName) || /^signatures\.json$/i.test(baseName)) continue;

    let data = entry.getData();
    const fileKey = pathToKey.get(rel.toLowerCase()) || pathToKey.get(normName.toLowerCase()) || null;
    if (fileKey) {
      data = decryptSplitCfb8(data, fileKey);
    }

    if (hasLevelDat && /(^|\/)db\//i.test(rel)) {
      data = decryptDbBuffer(rel, data, matchedKey ? [matchedKey, ...candidateKeys] : candidateKeys);
    }
    if (hasLevelDat && baseName.toLowerCase() === 'level.dat') {
      data = patchLevelDat(data);
    }
    if (isSkinOrPersona && baseName.toLowerCase() === 'skins.json') {
      data = patchSkinsJson(data);
    }
    if (isSkinOrPersona && baseName.toLowerCase() === 'manifest.json') {
      data = patchSkinManifestUuids(data);
    }

    outZip.addFile(normName, data);
  }

  const ext = detectExtension(packType, hasLevelDat, moduleTypes);
  const fileName = `${sanitizeFileName(title)}.${ext}`;
  return {
    buffer: outZip.toBuffer(),
    fileName,
    ext,
    matchedKey,
  };
}
