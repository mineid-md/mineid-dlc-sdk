import type {
  DlcItem,
  DownloadProgress,
  MineidClient,
  MineidClientOptions,
  SearchDlcOptions,
} from './index.js';

export * from './index.js';

export interface DownloadDlcBrowserOptions {
  id: string;
  variant?: string;
  headers?: Record<string, string>;
  onProgress?: (progress: DownloadProgress) => void;
  JSZip: any;
}

export interface DownloadDlcBrowserByIdOptions {
  variant?: string;
  headers?: Record<string, string>;
  onProgress?: (progress: DownloadProgress) => void;
  JSZip: any;
}

export interface SearchAndDownloadBrowserOptions extends SearchDlcOptions, DownloadDlcBrowserByIdOptions {}

export interface DownloadDlcBrowserResult {
  blob: Blob;
  fileName: string;
  ext: 'mcpack' | 'mcworld' | 'mcaddon' | (string & {});
}

export interface SearchAndDownloadBrowserResult extends DownloadDlcBrowserResult {
  item: DlcItem;
}

export function createMineidClient(options?: MineidClientOptions): MineidClient;
export function downloadDlcBrowser(
  id: string,
  options: DownloadDlcBrowserByIdOptions,
): Promise<DownloadDlcBrowserResult>;
export function downloadDlcBrowser(options: DownloadDlcBrowserOptions): Promise<DownloadDlcBrowserResult>;
export function searchAndDownloadBrowser(
  query: string,
  options: SearchAndDownloadBrowserOptions,
): Promise<SearchAndDownloadBrowserResult>;
