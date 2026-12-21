import type {
  ResolvedMedia,
  ResolvedMediaItem,
  ResolvedVideoQuality,
} from "@/lib/server/resolved-media";
import { MediaResolutionError } from "@/lib/server/media-resolution-error";
import { labelForDimensions } from "@/lib/server/video-quality-label";

interface FxVideoVariant {
  content_type: string;
  url: string;
  bitrate?: number;
}

interface FxMedia {
  type: "photo" | "video" | "gif";
  url: string;
  thumbnail_url?: string;
  width?: number;
  height?: number;
  // Seconds.
  duration?: number;
  variants?: FxVideoVariant[];
}

interface FxTweetContent {
  author?: { screen_name?: string };
  media?: { all?: FxMedia[] };
}

interface FxTweet extends FxTweetContent {
  // The post a Quote Post quotes; its media is not repeated in the quoting
  // post's own media.
  quote?: FxTweetContent;
}

const RESOLUTION_PATTERN = /(\d+)x(\d+)/;

function isMp4Url(url: string): boolean {
  return URL.canParse(url) && new URL(url).pathname.endsWith(".mp4");
}

function buildVideoQualities(media: FxMedia): ResolvedVideoQuality[] {
  const durationSec = media.duration ?? 0;
  const mp4Variants = (media.variants ?? []).filter(
    (variant) => variant.content_type === "video/mp4",
  );
  // A gif sometimes lists no variants, only its single mp4 as `url`.
  const variants: FxVideoVariant[] =
    mp4Variants.length > 0 || !isMp4Url(media.url)
      ? mp4Variants
      : [{ content_type: "video/mp4", url: media.url }];

  return variants
    .map((variant, index): ResolvedVideoQuality => {
      // Resolution is usually encoded in the variant URL path (.../vid/WxH/...),
      // but gif mp4s (.../tweet_video/...) often lack it — fall back to the
      // media's overall dimensions, then to an index-based label so the
      // variant is never silently dropped.
      const match = variant.url.match(RESOLUTION_PATTERN);
      const width = match ? Number(match[1]) : (media.width ?? 0);
      const height = match ? Number(match[2]) : (media.height ?? 0);
      const bitrate = variant.bitrate ?? 0;
      // bitrate (bits/sec) * duration (s) / 8 (bits->bytes) / 1e6 (bytes->MB)
      const approxSizeMb = (bitrate * durationSec) / 8e6;
      return {
        label:
          width > 0 && height > 0 ? labelForDimensions(width, height) : `Quality ${index + 1}`,
        width,
        height,
        url: variant.url,
        approxSizeMb,
      };
    })
    .sort((a, b) => b.width - a.width);
}

// "video" and "gif" both carry mp4s and map to the same video item; one with
// no mp4 at all has nothing to offer and is dropped.
function mapMedia(media: FxMedia): ResolvedMediaItem | null {
  if (media.type === "photo") {
    return media.url ? { kind: "image", imageUrl: media.url } : null;
  }
  const qualities = buildVideoQualities(media);
  if (qualities.length === 0) return null;
  return {
    kind: "video",
    ...(media.thumbnail_url ? { posterUrl: media.thumbnail_url } : {}),
    qualities,
  };
}

function mapAllMedia(content: FxTweetContent | undefined): ResolvedMediaItem[] {
  return (content?.media?.all ?? []).map(mapMedia).filter((item) => item !== null);
}

/**
 * Maps the `tweet` object of an FxTwitter API response to our internal
 * ResolvedMedia shape, one item per attached photo or video in the post's
 * own order. Pure/no I/O — throws MediaResolutionError for posts with no
 * author or no media. Gifs are delivered as mp4 and flow through the same
 * mapping as a regular video. A Quote Post with no media of its own maps to
 * the quoted post's media, credited to the quoted post's author (see
 * docs/adr/0005-quote-post-media-fallback.md).
 */
export function mapTweetJsonToMedia(tweet: unknown, postUrl: string): ResolvedMedia {
  const parsed = tweet as FxTweet | null;

  const authorHandle = parsed?.author?.screen_name;
  if (!parsed || !authorHandle) {
    throw new MediaResolutionError("unsupported-post");
  }

  const items = mapAllMedia(parsed);
  if (items.length > 0) {
    return { platform: "x", postUrl, authorHandle, items };
  }

  const quotedItems = mapAllMedia(parsed.quote);
  if (quotedItems.length === 0) {
    throw new MediaResolutionError("no-media");
  }
  return {
    platform: "x",
    postUrl,
    authorHandle: parsed.quote?.author?.screen_name ?? authorHandle,
    items: quotedItems,
  };
}
