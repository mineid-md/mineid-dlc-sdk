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
      continue;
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

function detectExtension(packType, hasLevelDat, moduleTypes, isMultiPack = false) {
  const pt = String(packType || '').toLowerCase();
  if (hasLevelDat || pt.includes('world')) return 'mcworld';
  if (isMultiPack || moduleTypes.size > 1 || pt.includes('addon') || pt.includes('mashup')) return 'mcaddon';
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
      continue;
    }
  }
  return null;
}

function normalizePath(name) {
  return String(name || '').replace(/\\/g, '/').replace(/^\/+/, '');
}

function dirnamePrefix(normPath) {
  const idx = normPath.lastIndexOf('/');
  return idx >= 0 ? normPath.slice(0, idx + 1) : '';
}

function readManifestInfo(entry) {
  if (!entry) return { uuid: '', moduleTypes: new Set() };
  try {
    const mJson = JSON.parse(entry.getData().toString('utf8'));
    const uuid = String(mJson?.header?.uuid || mJson?.uuid || '').toLowerCase();
    const moduleTypes = new Set();
    for (const mod of mJson?.modules || []) {
      if (mod?.type) moduleTypes.add(String(mod.type).toLowerCase());
    }
    return { uuid, moduleTypes };
  } catch {
    return { uuid: '', moduleTypes: new Set() };
  }
}

function decryptSinglePackZip(inZip, { packType = 'DLC', keys = [], defaultSkinKey = '' } = {}) {
  const outZip = new AdmZip();
  const entries = inZip.getEntries().filter((e) => !e.isDirectory && !normalizePath(e.entryName).startsWith('__MACOSX/'));
  const byPath = new Map(entries.map((e) => [normalizePath(e.entryName), e]));

  const hasLevelDat = entries.some((e) => normalizePath(e.entryName).split('/').pop().toLowerCase() === 'level.dat');
  const allModuleTypes = new Set();
  const manifestByPrefix = new Map();

  for (const [normName, entry] of byPath.entries()) {
    const base = normName.split('/').pop().toLowerCase();
    if (base === 'manifest.json') {
      const info = readManifestInfo(entry);
      manifestByPrefix.set(dirnamePrefix(normName), info);
      for (const mt of info.moduleTypes) allModuleTypes.add(mt);
    }
  }

  const isSkinOrPersona = allModuleTypes.has('skin_pack') || /skin|persona/i.test(String(packType || ''));
  const contentsEntries = [...byPath.entries()].filter(
    ([normName]) => normName.split('/').pop().toLowerCase() === 'contents.json',
  );

  // Decrypt every contents.json scope (root AND nested behavior_packs/*/ resource_packs/*/)
  const scopeKeyMaps = [];
  const globalMatchedKeys = [];
  for (const [contentsPath, contentsEntry] of contentsEntries) {
    const prefix = dirnamePrefix(contentsPath);
    const contentsRaw = contentsEntry.getData();
    const contentsUuid = readContentsHeaderPackUuid(contentsRaw);
    const manifestInfo = manifestByPrefix.get(prefix) || { uuid: '', moduleTypes: new Set() };
    const candidateKeys = buildCandidateKeys({
      manifestUuid: manifestInfo.uuid,
      contentsUuid,
      isSkinOrPersona: isSkinOrPersona || manifestInfo.moduleTypes.has('skin_pack'),
      serverKeys: keys,
      defaultSkinKey,
    });
    const dec = tryDecryptContentsJson(contentsRaw, candidateKeys);
    if (dec) {
      if (!globalMatchedKeys.includes(dec.key)) globalMatchedKeys.push(dec.key);
      const pathMap = new Map();
      for (const item of dec.parsed.content) {
        if (item?.path && item?.key) {
          pathMap.set(normalizePath(item.path).toLowerCase(), String(item.key));
        }
      }
      scopeKeyMaps.push({ prefix, pathMap, matchedKey: dec.key, candidateKeys });
    }
  }

  // Sort longest prefix first so nested sub-pack keys take priority over root
  scopeKeyMaps.sort((a, b) => b.prefix.length - a.prefix.length);

  const fallbackCandidateKeys = buildCandidateKeys({
    manifestUuid: manifestByPrefix.get('')?.uuid || '',
    contentsUuid: '',
    isSkinOrPersona,
    serverKeys: keys,
    defaultSkinKey,
  });
  const dbCandidateKeys = [...new Set([...globalMatchedKeys, ...fallbackCandidateKeys])];

  for (const [normName, entry] of byPath.entries()) {
    const baseName = normName.split('/').pop();
    if (/^contents\.json$/i.test(baseName) || /^signatures\.json$/i.test(baseName)) continue;

    let data = entry.getData();
    let fileKey = null;
    for (const scope of scopeKeyMaps) {
      if (scope.prefix && !normName.startsWith(scope.prefix)) continue;
      const rel = scope.prefix ? normName.slice(scope.prefix.length) : normName;
      const found = scope.pathMap.get(rel.toLowerCase()) || scope.pathMap.get(normName.toLowerCase());
      if (found) {
        fileKey = found;
        break;
      }
    }
    if (fileKey) {
      data = decryptSplitCfb8(data, fileKey);
    }

    if (hasLevelDat && /(^|\/)db\//i.test(normName)) {
      data = decryptDbBuffer(normName, data, dbCandidateKeys);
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

  return {
    buffer: outZip.toBuffer(),
    hasLevelDat,
    moduleTypes: allModuleTypes,
    matchedKey: globalMatchedKeys[0] || null,
  };
}

function collectInnerPackZips(zipBuffer) {
  const outer = new AdmZip(Buffer.isBuffer(zipBuffer) ? zipBuffer : Buffer.from(zipBuffer));
  const entries = outer.getEntries().filter((e) => !e.isDirectory && !normalizePath(e.entryName).startsWith('__MACOSX/'));
  const hasPackMarker = entries.some((e) => {
    const base = normalizePath(e.entryName).split('/').pop().toLowerCase();
    return base === 'manifest.json' || base === 'contents.json' || base === 'level.dat';
  });
  if (hasPackMarker) return [{ name: '', zip: outer }];

  const innerZips = entries.filter((e) => /\.zip$/i.test(e.entryName));
  if (innerZips.length === 0) return [{ name: '', zip: outer }];

  const out = [];
  for (const e of innerZips) {
    try {
      const inner = new AdmZip(e.getData());
      const baseName = normalizePath(e.entryName).split('/').pop().replace(/\.zip$/i, '');
      out.push({ name: baseName || `pack${out.length}`, zip: inner });
    } catch {
      continue;
    }
  }
  return out.length ? out : [{ name: '', zip: outer }];
}

export function decryptArchiveBuffer(zipBuffer, { title = 'MineID_DLC', packType = 'DLC', keys = [], defaultSkinKey = '' } = {}) {
  const innerPacks = collectInnerPackZips(zipBuffer);

  if (innerPacks.length === 1) {
    const single = decryptSinglePackZip(innerPacks[0].zip, { packType, keys, defaultSkinKey });
    const ext = detectExtension(packType, single.hasLevelDat, single.moduleTypes, false);
    const fileName = `${sanitizeFileName(title)}.${ext}`;
    return {
      buffer: single.buffer,
      fileName,
      ext,
      matchedKey: single.matchedKey,
    };
  }

  // Multi-pack container (e.g. Add-On with behavior + resource pack zips)
  const addonZip = new AdmZip();
  const combinedModules = new Set();
  let anyLevelDat = false;
  let firstMatchedKey = null;

  for (let i = 0; i < innerPacks.length; i++) {
    const { name, zip } = innerPacks[i];
    const dec = decryptSinglePackZip(zip, { packType, keys, defaultSkinKey });
    if (dec.hasLevelDat) anyLevelDat = true;
    for (const mt of dec.moduleTypes) combinedModules.add(mt);
    if (!firstMatchedKey && dec.matchedKey) firstMatchedKey = dec.matchedKey;
    const packEntryName = `${sanitizeFileName(name || `pack${i}`)}.mcpack`;
    addonZip.addFile(packEntryName, dec.buffer);
  }

  const ext = detectExtension(packType, anyLevelDat, combinedModules, true);
  const fileName = `${sanitizeFileName(title)}.${ext}`;
  return {
    buffer: addonZip.toBuffer(),
    fileName,
    ext,
    matchedKey: firstMatchedKey,
  };
}
