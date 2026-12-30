# `mineid-dlc-sdk`

JavaScript & TypeScript SDK untuk **MineID DLC API** — mendukung **Node.js** (bot WhatsApp, Discord, Telegram, CLI) dan **Browser**.

## Instalasi

```bash
npm install github:mineid-md/mineid-dlc-sdk#v1.1.1
```

Atau selalu ikuti versi terbaru di branch `main`:

```bash
npm install github:mineid-md/mineid-dlc-sdk
```

Untuk penggunaan di **Browser**, pasang juga `jszip`:

```bash
npm install github:mineid-md/mineid-dlc-sdk#v1.1.1 jszip
```

## Penggunaan Singkat

### 1. Node.js / Bot (1 baris langsung jalan)

```js
import fs from 'node:fs'
import { searchDlc, getDlcDetail, downloadDlc, searchAndDownload } from 'mineid-dlc-sdk'

// Cari langsung tanpa createMineidClient()
const { data } = await searchDlc('Actions & Stuff', { type: 'addon', sort: 'newest' })

// Ambil detail
const { data: detail } = await getDlcDetail(data[0].id)

// Download langsung pakai string ID
const dl = await downloadDlc('UUID-DLC')

// Atau cari + download sekaligus
const { buffer, fileName, item } = await searchAndDownload('Actions & Stuff', {
  onProgress({ percent }) {
    if (percent !== null) console.log(`Progress: ${percent}%`)
  },
})
fs.writeFileSync(fileName, buffer)
console.log('Selesai:', fileName, item.title)
```

### 2. Node.js / Bot (dengan `createMineidClient()` & helper format)

```js
import fs from 'node:fs'
import {
  createMineidClient,
  downloadDlc,
  formatPrice,
  formatSize,
  formatMinecraftVersion,
} from 'mineid-dlc-sdk'

const client = createMineidClient()

// Cari DLC dengan filter
const search = await client.searchDlc('Actions & Stuff', {
  type: 'addon',
  sort: 'newest',
  price: 'all',
  page: 1,
  limit: 20,
})
const id = search.data[0].id

// Ambil detail & DLC serupa
const detail = await client.getDlcDetail(id)
const d = detail.data
console.log(d.title, formatPrice(d.price), formatSize(d.fileSizeBytes))
console.log('Versi MC:', formatMinecraftVersion(d.minMinecraftVersion, d.maxMinecraftVersion))

const similar = await client.getSimilarDlc(id, { limit: 10 })

// Unduh menjadi file siap import (.mcpack / .mcworld / .mcaddon) dengan progress
const { buffer, fileName, ext } = await downloadDlc({
  id,
  onProgress({ loaded, total, percent }) {
    console.log(percent !== null ? `Progress: ${percent}%` : `Terunduh: ${formatSize(loaded)}`)
  },
})
fs.writeFileSync(fileName, buffer)
console.log('Selesai:', fileName)
```

### 3. Memilih Varian Unduhan (`downloadVariants`)

Beberapa DLC menyediakan lebih dari satu varian unduhan di `detail.data.downloadVariants`:

```js
const detail = await client.getDlcDetail(id)
const variants = detail.data.downloadVariants || []

if (variants.length > 0) {
  const chosen = variants[0].key || variants[0].id
  const { buffer, fileName } = await downloadDlc({ id, variant: chosen })
  fs.writeFileSync(fileName, buffer)
}
```

### 4. Kreator DLC & Banner

```js
const creators = await client.listCreators({ q: 'Oreville', page: 1, limit: 10 })
const first = creators.data[0]
console.log(first.filterName, first.bannerUrl)

// Detail & statistik kreator (beserta bannerUrl)
const info = await client.getCreatorDetail(first.filterId)

// Daftar DLC milik kreator
const items = await client.getCreatorItems(first.filterId, {
  sort: 'newest',
  page: 1,
  limit: 20,
})

// Resize thumbnail / banner
const resizedBanner = client.getImageUrl(first.bannerUrl, { w: 1200, q: 85 })
```

### 5. Browser / Web

```js
import JSZip from 'jszip'
import { downloadDlcBrowser, searchAndDownloadBrowser } from 'mineid-dlc-sdk/browser'

// Download pakai string ID
const { blob, fileName } = await downloadDlcBrowser('UUID-DLC', {
  JSZip,
  onProgress({ percent }) {
    if (percent !== null) console.log(`Progress: ${percent}%`)
  },
})

// Atau cari + download 1 baris
// const { blob, fileName, item } = await searchAndDownloadBrowser('Actions & Stuff', { JSZip })

const a = document.createElement('a')
a.href = URL.createObjectURL(blob)
a.download = fileName
a.click()
```

## API Reference

### `createMineidClient(options?)`

Opsi:
- `headers` *(opsional)* — objek header HTTP tambahan
- `timeoutMs` *(opsional)* — timeout request dalam milidetik (default `20000`)

Method **Katalog & Filter**:
- `discover({ lang?, limit?, refresh? })` — daftar beranda/kurasi DLC
- `searchDlc(query?, options?)` — pencarian DLC dengan filter lengkap
- `catalog(options?)` — jelajah katalog DLC dengan filter lengkap
- `getFilters()` — daftar kategori, sort, harga, ketersediaan, dan langganan
- `getStats()` — statistik katalog DLC

Opsi filter untuk `searchDlc` & `catalog`:
- `page`, `limit` — pagination
- `type` — tipe pack (`world`, `addon`, `texture`, `mashup`, `skin`, `persona`)
- `category`, `other` — filter kategori/subkategori
- `collection` — koleksi khusus (`update`, `new_dlc`)
- `ids` — array atau string koma UUID DLC tertentu
- `price` — `all` / `free`
- `subscription` — `all` / `pass` / `realms`
- `availability` — `all` / `available` / `unavailable`
- `onlyReady` — boolean filter item siap unduh
- `showSkins` — boolean tampilkan/sembunyikan skin pack
- `sort` — `relevance`, `newest`, `oldest`, `mostRated`, `leastRated`, `ratingDesc`, `priceAsc`, `priceDesc`
- `lang` — bahasa (mis. `en-US`, `id-ID`)
- `refresh` — boolean paksa ambil data terbaru

Method **Detail, Serupa & Unduhan**:
- `getDlcDetail(id, { lang? })` — detail lengkap 1 DLC
- `getSimilarDlc(id, { lang?, limit? })` — daftar DLC serupa
- `getDownloadInfo(id)` — info unduhan DLC
- `getDirectSpec(id, { variant? })` — spesifikasi unduhan langsung

Properti utama di `detail.data` (`getDlcDetail`):
- **Info dasar:** `id`, `title`, `titleId`, `description`, `type`, `packType`, `category`, `creator`, `creatorId`, `version`, `price`, `tags`, `offerId`, `deepLink`
- **Kompatibilitas & teknis:** `minMinecraftVersion`, `maxMinecraftVersion`, `hasVibrantVisuals`, `fileSizeBytes`, `platforms`, `platformsRaw`, `packIdentity`, `skinCount`, `pieceType`
- **Rating & tanggal:** `rating`, `ratingCount`, `ratingBreakdown`, `releaseDate`, `creationDate`, `lastModifiedDate`, `lastUpdated`
- **Media:** `thumbnail`, `packIcon`, `panorama`, `images`, `videoUrl`, `displayProperties`
- **Konten tambahan:** `howTo`, `faq`, `changelog`, `changelogMap`, `bundleItems`
- **Multi-bahasa:** `titleMap`, `descriptionMap`
- **Unduhan:** `downloadVariants`, `filesSummary`

Method **Kreator DLC**:
- `listCreators({ q?, page?, limit?, refresh? })` — daftar kreator (`filterId`, `filterName`, `bannerUrl`)
- `getCreatorDetail(idOrName)` — detail & statistik kreator (beserta `bannerUrl`)
- `getCreatorItems(idOrName, { q?, category?, other?, page?, limit?, availability?, onlyReady?, showSkins?, sort?, lang? })` — daftar DLC milik kreator

Helper:
- `getImageUrl(remoteUrl, { w?, q? })` — URL gambar/banner ter-resize
- `formatPrice(coins)` — format harga (`Gratis` / `310 Minecoins`)
- `formatSize(bytes)` — format ukuran file (`24.5 MB`)
- `formatMinecraftVersion(min, max)` — format rentang versi Minecraft (`1.20.0 – 1.21.50`)

### `downloadDlc(options)` *(Node.js)*

Opsi:
- `id` *(wajib)* — UUID DLC Marketplace
- `variant` *(opsional)* — varian unduhan jika tersedia
- `headers` *(opsional)* — header HTTP tambahan
- `onProgress` *(opsional)* — callback `({ loaded, total, percent })`

Mengembalikan `{ buffer, fileName, ext }`. Jika DLC belum tersedia, fungsi akan melempar error `"DLC ini belum tersedia untuk diunduh."`.

### `downloadDlcBrowser(options)` *(Browser)*

Opsi:
- `id` *(wajib)* — UUID DLC Marketplace
- `JSZip` *(wajib)* — class `JSZip` dari paket `jszip`
- `variant` *(opsional)* — varian unduhan jika tersedia
- `headers` *(opsional)* — header HTTP tambahan
- `onProgress` *(opsional)* — callback `({ loaded, total, percent })`

Mengembalikan `{ blob, fileName, ext }`. Jika DLC belum tersedia, fungsi akan melempar error `"DLC ini belum tersedia untuk diunduh."`.

## Pilihan Bahasa (`lang`)

Opsi `lang` tersedia pada `discover`, `searchDlc`, `catalog`, `getDlcDetail`, `getSimilarDlc`, dan `getCreatorItems`.

Format yang didukung: kode 2 huruf (mis. `'id'`, `'en'`) atau locale lengkap (mis. `'id-ID'`, `'en-US'`).

Contoh:

```js
import { searchDlc, getDlcDetail } from 'mineid-dlc-sdk'

const { data } = await searchDlc('Actions & Stuff', { lang: 'id-ID' })
const { data: detail } = await getDlcDetail(data[0].id, { lang: 'id-ID' })

console.log(detail.title)
console.log(detail.description)

// Semua terjemahan yang tersedia
console.log(Object.keys(detail.titleMap))
console.log(detail.titleMap['ja-JP'])
console.log(detail.descriptionMap['en-US'])
```

Kode bahasa umum yang tersedia:
`id-ID`, `en-US`, `en-GB`, `ja-JP`, `ko-KR`, `zh-CN`, `zh-TW`, `es-ES`, `es-MX`, `pt-BR`, `pt-PT`, `fr-FR`, `fr-CA`, `de-DE`, `it-IT`, `ru-RU`, `uk-UA`, `tr-TR`, `nl-NL`, `pl-PL`, `sv-SE`, `nb-NO`, `da-DK`, `fi-FI`, `cs-CZ`, `sk-SK`, `hu-HU`, `el-GR`, `bg-BG`.

## TypeScript

File deklarasi tipe (`types/index.d.ts` & `types/browser.d.ts`) sudah disertakan langsung untuk autocomplete dan type checking.

## Kebutuhan

- Node.js `>= 18.0.0`
- `jszip` hanya diperlukan untuk entrypoint `mineid-dlc-sdk/browser`

## Lisensi

MIT
