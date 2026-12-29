export interface MineidClientOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export type DlcType = 'world' | 'addon' | 'texture' | 'mashup' | 'skin' | 'persona' | (string & {});

export type DlcSort =
  | 'relevance'
  | 'newest'
  | 'oldest'
  | 'mostRated'
  | 'leastRated'
  | 'ratingDesc'
  | 'priceAsc'
  | 'priceDesc'
  | (string & {});

export type DlcPrice = 'all' | 'free' | (string & {});
export type DlcSubscription = 'all' | 'pass' | 'realms' | (string & {});
export type DlcAvailability = 'all' | 'available' | 'unavailable' | (string & {});
export type DlcCollection = 'update' | 'new_dlc' | (string & {});

export interface Pagination {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ApiResponse<T = any> {
  success: boolean;
  data: T;
  pagination?: Pagination;
  message?: string;
  [key: string]: any;
}

export interface DiscoverOptions {
  lang?: string;
  limit?: number;
  refresh?: boolean;
}

export interface SearchDlcOptions {
  page?: number;
  limit?: number;
  type?: DlcType;
  category?: string;
  other?: string;
  collection?: DlcCollection;
  ids?: string[] | string;
  price?: DlcPrice;
  subscription?: DlcSubscription;
  availability?: DlcAvailability;
  onlyReady?: boolean;
  showSkins?: boolean;
  sort?: DlcSort;
  lang?: string;
  refresh?: boolean;
}

export interface CatalogOptions extends SearchDlcOptions {
  q?: string;
}

export interface DetailOptions {
  lang?: string;
}

export interface SimilarOptions {
  lang?: string;
  limit?: number;
}

export interface DirectSpecOptions {
  variant?: string;
}

export interface CreatorListOptions {
  q?: string;
  page?: number;
  limit?: number;
  refresh?: boolean;
}

export interface CreatorItemsOptions {
  q?: string;
  category?: string;
  other?: string;
  page?: number;
  limit?: number;
  availability?: DlcAvailability;
  onlyReady?: boolean;
  showSkins?: boolean;
  sort?: DlcSort;
  lang?: string;
}

export interface ImageUrlOptions {
  w?: number;
  q?: number;
}

export interface CreatorSummary {
  filterId: string;
  filterName: string;
  bannerUrl?: string | null;
  [key: string]: any;
}

export interface DownloadVariant {
  id?: string;
  key?: string;
  label?: string;
  name?: string;
  [key: string]: any;
}

export interface DlcItem {
  id: string;
  title: string;
  type?: string;
  packType?: string;
  category?: string;
  creator?: string;
  creatorId?: string;
  price?: number;
  rating?: number;
  ratingCount?: number;
  thumbnail?: string;
  releaseDate?: string;
  [key: string]: any;
}

export interface DlcDetail extends DlcItem {
  titleId?: string;
  description?: string;
  version?: string;
  tags?: string[];
  offerId?: string;
  deepLink?: string;
  minMinecraftVersion?: string;
  maxMinecraftVersion?: string;
  hasVibrantVisuals?: boolean;
  fileSizeBytes?: number;
  platforms?: any[];
  platformsRaw?: string[];
  packIdentity?: any;
  skinCount?: number;
  pieceType?: string;
  ratingBreakdown?: any;
  creationDate?: string;
  lastModifiedDate?: string;
  lastUpdated?: string;
  packIcon?: string;
  panorama?: string;
  images?: any[];
  videoUrl?: string;
  displayProperties?: Record<string, any>;
  howTo?: any;
  faq?: any;
  changelog?: any;
  changelogMap?: Record<string, any>;
  bundleItems?: any[];
  titleMap?: Record<string, string>;
  descriptionMap?: Record<string, string>;
  downloadVariants?: DownloadVariant[];
  filesSummary?: any;
}

export interface FilterOption {
  key: string;
  label: string;
}

export interface FiltersData {
  categories: FilterOption[];
  sortOptions: FilterOption[];
  prices: FilterOption[];
  availability: FilterOption[];
  subscriptions: FilterOption[];
}

export interface DownloadProgress {
  loaded: number;
  total: number | null;
  percent: number | null;
}

export interface DownloadDlcOptions {
  id: string;
  variant?: string;
  headers?: Record<string, string>;
  onProgress?: (progress: DownloadProgress) => void;
}

export interface DownloadDlcResult {
  buffer: Buffer;
  fileName: string;
  ext: 'mcpack' | 'mcworld' | 'mcaddon' | (string & {});
}

export interface MineidClient {
  discover(options?: DiscoverOptions): Promise<ApiResponse>;
  searchDlc(query?: string, options?: SearchDlcOptions): Promise<ApiResponse<DlcItem[]>>;
  catalog(options?: CatalogOptions): Promise<ApiResponse<DlcItem[]>>;
  getFilters(): Promise<ApiResponse<FiltersData>>;
  getStats(): Promise<ApiResponse>;
  getDlcDetail(id: string, options?: DetailOptions): Promise<ApiResponse<DlcDetail>>;
  getSimilarDlc(id: string, options?: SimilarOptions): Promise<ApiResponse<DlcItem[]>>;
  getDownloadInfo(id: string): Promise<ApiResponse>;
  getDirectSpec(id: string, options?: DirectSpecOptions): Promise<any>;
  listCreators(options?: CreatorListOptions): Promise<ApiResponse<CreatorSummary[]>>;
  getCreatorDetail(idOrName: string): Promise<ApiResponse<{ creator: CreatorSummary; stats: any }>>;
  getCreatorItems(
    idOrName: string,
    options?: CreatorItemsOptions,
  ): Promise<ApiResponse<{ creator: CreatorSummary; items: DlcItem[] }>>;
  getImageUrl(remoteUrl: string, options?: ImageUrlOptions): string;
}

export interface DownloadByIdOptions {
  variant?: string;
  headers?: Record<string, string>;
  onProgress?: (progress: DownloadProgress) => void;
}

export interface SearchAndDownloadOptions extends SearchDlcOptions, DownloadByIdOptions {}

export interface SearchAndDownloadResult extends DownloadDlcResult {
  item: DlcItem;
}

export function createMineidClient(options?: MineidClientOptions): MineidClient;
export function discover(options?: DiscoverOptions): Promise<ApiResponse>;
export function searchDlc(query?: string, options?: SearchDlcOptions): Promise<ApiResponse<DlcItem[]>>;
export function catalog(options?: CatalogOptions): Promise<ApiResponse<DlcItem[]>>;
export function getFilters(): Promise<ApiResponse<FiltersData>>;
export function getStats(): Promise<ApiResponse>;
export function getDlcDetail(id: string, options?: DetailOptions): Promise<ApiResponse<DlcDetail>>;
export function getSimilarDlc(id: string, options?: SimilarOptions): Promise<ApiResponse<DlcItem[]>>;
export function getDownloadInfo(id: string): Promise<ApiResponse>;
export function getDirectSpec(id: string, options?: DirectSpecOptions): Promise<any>;
export function listCreators(options?: CreatorListOptions): Promise<ApiResponse<CreatorSummary[]>>;
export function getCreatorDetail(idOrName: string): Promise<ApiResponse<{ creator: CreatorSummary; stats: any }>>;
export function getCreatorItems(
  idOrName: string,
  options?: CreatorItemsOptions,
): Promise<ApiResponse<{ creator: CreatorSummary; items: DlcItem[] }>>;
export function getImageUrl(remoteUrl: string, options?: ImageUrlOptions): string;
export function downloadDlc(id: string, options?: DownloadByIdOptions): Promise<DownloadDlcResult>;
export function downloadDlc(options: DownloadDlcOptions): Promise<DownloadDlcResult>;
export function searchAndDownload(query: string, options?: SearchAndDownloadOptions): Promise<SearchAndDownloadResult>;
export function formatPrice(coins: number | null | undefined): string;
export function formatSize(bytes: number | null | undefined): string;
export function formatMinecraftVersion(min?: string | null, max?: string | null): string | null;
