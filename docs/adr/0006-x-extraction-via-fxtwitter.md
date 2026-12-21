# X media is read from the FxTwitter API

X posts were read from `cdn.syndication.twimg.com/tweet-result`, the unauthenticated endpoint behind X's embedded-tweet widget. In December 2026 it started answering `403 {"error":"Forbidden."}` to every request, whatever the tweet, token, or headers, and on both its hosts (`cdn.syndication.twimg.com`, `syndication.x.com`). X's own embed script still calls it, but now adds params and headers derived from the tweet id through obfuscated code with a hardcoded key.

We now fetch `https://api.fxtwitter.com/status/<id>`, the free, community-run FxTwitter API. Its `tweet` object gives `author.screen_name`, `media.all` (each item `photo`, `video` or `gif`, with mp4 `variants` carrying bitrates), and `quote` for the quoted post. It answers 404 for a missing post and 401 for a protected account's post.

We rejected reproducing X's new request signature. It would keep us on X's own endpoint, but the key and the obfuscation can change at any time, and each change breaks X support until someone reverse-engineers it again.

## Consequences

- X support depends on a third party with no SLA. If FxTwitter goes down or changes its response shape, X resolves to `unknown`. The alternatives are the vxtwitter API or going back to the syndication endpoint with its signature.
- Media URLs are still X's own (`pbs.twimg.com`, `video.twimg.com`), so the proxy allowlist (ADR 0002) is unchanged.
- FxTwitter sees which post IDs our server asks about, though not who asked.
