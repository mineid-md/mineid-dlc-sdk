const BASE_URL = 'https://api.mineid.my.id';

function buildSearchParams(query = '', options = {}) {
  const ids = Array.isArray(options.ids) ? options.ids.filter(Boolean).join(',') : options.ids;
  return {
    q: query,
    page: options.page,
    limit: options.limit,
    type: options.type,
    category: options.category,
    other: options.other,
    collection: options.collection,
    ids,
    price: options.price,
    subscription: options.subscription,
    availability: options.availability,
    onlyReady: options.onlyReady !== undefined ? String(Boolean(options.onlyReady)) : undefined,
    showSkins: options.showSkins !== undefined ? String(Boolean(options.showSkins)) : undefined,
    sort: options.sort,
    lang: options.lang,
    refresh: options.refresh ? '1' : undefined,
  };
}

export function createMineidClient({ headers = {}, timeoutMs = 20_000 } = {}) {
  const base = BASE_URL;

  async function requestJson(path, params = {}) {
    const url = new URL(`${base}${path}`);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v));
      }
    }
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        ...headers,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`Respons bukan JSON dari ${path} (HTTP ${res.status})`);
    }
    if (!res.ok || json?.success === false) {
      throw new Error(json?.message || `HTTP ${res.status} dari ${path}`);
    }
    return json;
  }

  return {
    discover(options = {}) {
      return requestJson('/discover', {
        lang: options.lang,
        limit: options.limit,
        refresh: options.refresh ? '1' : undefined,
      });
    },

    searchDlc(query = '', options = {}) {
      return requestJson('/search', buildSearchParams(query, options));
    },

    catalog(options = {}) {
      return requestJson('/catalog', buildSearchParams(options.q || '', options));
    },

    getFilters() {
      return requestJson('/filters');
    },

    getStats() {
      return requestJson('/stats');
    },

    getDlcDetail(id, options = {}) {
      return requestJson(`/detail/${encodeURIComponent(id)}`, {
        lang: options.lang,
      });
    },

    getSimilarDlc(id, options = {}) {
      return requestJson(`/recommendations/similar/${encodeURIComponent(id)}`, {
        lang: options.lang,
        limit: options.limit,
      });
    },

    getDownloadInfo(id) {
      return requestJson(`/download/${encodeURIComponent(id)}`);
    },

    async getDirectSpec(id, options = {}) {
      const json = await requestJson(`/direct/${encodeURIComponent(id)}`, {
        variant: options.variant,
      });
      return json.data || json;
    },

    listCreators(options = {}) {
      return requestJson('/creators', {
        q: options.q,
        page: options.page,
        limit: options.limit,
        refresh: options.refresh ? '1' : undefined,
      });
    },

    getCreatorDetail(idOrName) {
      return requestJson(`/creators/${encodeURIComponent(idOrName)}`);
    },

    getCreatorItems(idOrName, options = {}) {
      return requestJson(`/creators/${encodeURIComponent(idOrName)}/items`, {
        q: options.q,
        category: options.category,
        other: options.other,
        page: options.page,
        limit: options.limit,
        availability: options.availability,
        onlyReady: options.onlyReady !== undefined ? String(Boolean(options.onlyReady)) : undefined,
        showSkins: options.showSkins !== undefined ? String(Boolean(options.showSkins)) : undefined,
        sort: options.sort,
        lang: options.lang,
      });
    },

    getImageUrl(remoteUrl, { w = 640, q = 82 } = {}) {
      const url = new URL(`${base}/img`);
      url.searchParams.set('u', String(remoteUrl || ''));
      url.searchParams.set('w', String(w));
      url.searchParams.set('q', String(q));
      return url.toString();
    },
  };
}
