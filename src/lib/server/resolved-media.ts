// Server-internal shape, never serialized to the client: URLs here are the
// raw upstream CDN URLs straight from the Platform (the FxTwitter API
// response for X, an Instagram or Threads embed/page).
// enrichVideoQualitySizes probes these directly (HEAD request against the
// real CDN), which is why proxying can't happen before that step runs.
// toClientMedia() is the only place that turns this into the client-facing
// ParsedMedia, with every URL either hotlink-safe or already proxied.
import type { MediaKind, Platform } from "@/lib/media-types";

export type { MediaKind, Platform };

export interface ResolvedVideoQuality {
  label: string | null;
  width: number;
  height: number;
  url: string;
  approxSizeMb: number;
}

export type ResolvedMediaItem =
  | { kind: "image"; imageUrl: string }
  | { kind: "video"; posterUrl?: string; qualities: ResolvedVideoQuality[] };

export interface ResolvedMedia {
  platform: Platform;
  postUrl: string;
  authorHandle: string;
  // In the Post's own order, never empty.
  items: ResolvedMediaItem[];
}
