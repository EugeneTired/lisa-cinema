import { MediaCategory, MediaItem, StreamSource } from '../types';

export interface VideoProvider {
  readonly name: string;
  readonly enabled: boolean;
  search(query: string, category?: MediaCategory | 'all'): Promise<MediaItem[]>;
  getStreams(item: MediaItem, season?: number, episode?: number): Promise<StreamSource[]>;
}
