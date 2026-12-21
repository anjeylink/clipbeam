import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { mapTweetJsonToMedia } from "./map-tweet-to-media";
import type { ResolvedMedia, ResolvedVideoQuality } from "./resolved-media";

const POST_URL = "https://x.com/someone/status/123";

// The `tweet` object of a captured FxTwitter API response.
function fixtureTweet(name: string): unknown {
  const body = JSON.parse(
    readFileSync(join(__dirname, "__fixtures__/x", `${name}.json`), "utf8"),
  ) as { tweet: unknown };
  return body.tweet;
}

// The qualities of a post expected to hold exactly one video.
function videoQualities(media: ResolvedMedia): ResolvedVideoQuality[] {
  expect(media.items).toHaveLength(1);
  const [item] = media.items;
  if (item.kind !== "video") throw new Error("expected a video");
  return item.qualities;
}

const noMediaError = expect.objectContaining({ code: "no-media" });

describe("mapTweetJsonToMedia", () => {
  it("throws unsupported-post when the response has no tweet (not found)", () => {
    expect(() => mapTweetJsonToMedia(null, POST_URL)).toThrow(
      expect.objectContaining({ code: "unsupported-post" }),
    );
  });

  it("throws no-media for a text-only tweet", () => {
    expect(() => mapTweetJsonToMedia(fixtureTweet("text"), POST_URL)).toThrow(noMediaError);
  });

  it("maps a captured photo tweet to an image result", () => {
    const media = mapTweetJsonToMedia(fixtureTweet("photo"), POST_URL);
    expect(media).toEqual({
      platform: "x",
      postUrl: POST_URL,
      authorHandle: expect.any(String),
      items: [
        {
          kind: "image",
          imageUrl: expect.stringMatching(/^https:\/\/pbs\.twimg\.com\/media\//),
        },
      ],
    });
  });

  it("maps a captured video tweet to sorted, mp4-only qualities with a poster", () => {
    const media = mapTweetJsonToMedia(fixtureTweet("video"), POST_URL);
    expect(media.authorHandle).toBe("theQbanguy");
    expect(media.items[0]).toMatchObject({
      kind: "video",
      posterUrl: expect.stringMatching(/^https:\/\/pbs\.twimg\.com\//),
    });
    const qualities = videoQualities(media);
    expect(qualities.map((q) => q.label)).toEqual(["1080p", "720p", "360p", "270p"]);
    expect(qualities.every((q) => q.url.startsWith("https://video.twimg.com/"))).toBe(true);
    // 10368000 bits/s * 25.583 s / 8 / 1e6
    expect(qualities[0].approxSizeMb).toBeCloseTo(33.16, 1);
  });

  it("maps a multi-media tweet to one item per attachment, in the post's order", () => {
    const mixed = {
      author: { screen_name: "someone" },
      media: {
        all: [
          { type: "photo", url: "https://pbs.twimg.com/a.jpg" },
          {
            type: "video",
            url: "https://video.twimg.com/vid/1280x720/a.mp4",
            thumbnail_url: "https://pbs.twimg.com/poster.jpg",
            duration: 1,
            variants: [
              {
                content_type: "video/mp4",
                url: "https://video.twimg.com/vid/1280x720/a.mp4",
                bitrate: 2176000,
              },
            ],
          },
          { type: "photo", url: "https://pbs.twimg.com/b.jpg" },
        ],
      },
    };
    expect(mapTweetJsonToMedia(mixed, POST_URL).items).toEqual([
      { kind: "image", imageUrl: "https://pbs.twimg.com/a.jpg" },
      expect.objectContaining({
        kind: "video",
        posterUrl: "https://pbs.twimg.com/poster.jpg",
        qualities: [expect.objectContaining({ label: "720p" })],
      }),
      { kind: "image", imageUrl: "https://pbs.twimg.com/b.jpg" },
    ]);
  });

  it("drops a video with no mp4 at all rather than the whole post", () => {
    const tweet = {
      author: { screen_name: "someone" },
      media: {
        all: [
          { type: "photo", url: "https://pbs.twimg.com/a.jpg" },
          {
            type: "video",
            url: "https://video.twimg.com/a.m3u8",
            variants: [{ content_type: "application/x-mpegURL", url: "https://video.twimg.com/a.m3u8" }],
          },
        ],
      },
    };
    expect(mapTweetJsonToMedia(tweet, POST_URL).items).toEqual([
      { kind: "image", imageUrl: "https://pbs.twimg.com/a.jpg" },
    ]);
  });

  it("maps a gif through the same video path, using its own size when the URL has none", () => {
    const gif = {
      author: { screen_name: "someone" },
      media: {
        all: [
          {
            type: "gif",
            url: "https://video.twimg.com/tweet_video/a.mp4",
            thumbnail_url: "https://pbs.twimg.com/tweet_video_thumb/a.jpg",
            width: 480,
            height: 270,
          },
        ],
      },
    };
    const qualities = videoQualities(mapTweetJsonToMedia(gif, POST_URL));
    expect(qualities).toEqual([
      expect.objectContaining({
        label: "270p",
        url: "https://video.twimg.com/tweet_video/a.mp4",
        approxSizeMb: 0,
      }),
    ]);
  });

  describe("a Quote Post", () => {
    const quotedPhoto = {
      author: { screen_name: "original" },
      media: { all: [{ type: "photo", url: "https://pbs.twimg.com/quoted.jpg" }] },
    };

    it("maps a text-only quote to the quoted post's media, credited to its author", () => {
      const quote = { author: { screen_name: "quoter" }, quote: quotedPhoto };
      expect(mapTweetJsonToMedia(quote, POST_URL)).toEqual({
        platform: "x",
        postUrl: POST_URL,
        authorHandle: "original",
        items: [{ kind: "image", imageUrl: "https://pbs.twimg.com/quoted.jpg" }],
      });
    });

    it("prefers the quoting post's own media over the quoted post's", () => {
      const quote = {
        author: { screen_name: "quoter" },
        media: { all: [{ type: "photo", url: "https://pbs.twimg.com/own.jpg" }] },
        quote: quotedPhoto,
      };
      expect(mapTweetJsonToMedia(quote, POST_URL)).toEqual({
        platform: "x",
        postUrl: POST_URL,
        authorHandle: "quoter",
        items: [{ kind: "image", imageUrl: "https://pbs.twimg.com/own.jpg" }],
      });
    });

    it("throws no-media when the quoted post has no media either", () => {
      const quote = {
        author: { screen_name: "quoter" },
        quote: { author: { screen_name: "original" } },
      };
      expect(() => mapTweetJsonToMedia(quote, POST_URL)).toThrow(noMediaError);
    });
  });
});
