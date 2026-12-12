import type { AsciiLiveApi } from '@shared/types/api';

declare global {
  interface Window {
    asciiLive: AsciiLiveApi;
  }
}

export {};
