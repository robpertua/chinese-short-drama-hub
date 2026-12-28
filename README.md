# DramaShort — Chinese Short Drama Hub

Responsive catalogue starter for discovering Chinese short dramas. Includes title search, genre filters, a drama detail modal, a Cloudflare Worker API and a basic episode player.

## Current status
The catalogue contains clearly labelled demo entries only. It does not include real drama episodes or stream URLs. Connect a legitimate provider before publishing real titles.

## Run locally
Serve the project root with a static web server and run the Worker with Wrangler. The frontend requests `/api/catalog`.

## Cloudflare
Deploy with Wrangler after reviewing `wrangler.toml`. Configure `CATALOG_API_URL` and optionally `CATALOG_API_TOKEN` as Worker variables/secrets only for a provider whose terms permit the intended use.

## Provider data shape
The Worker expects an array, or an object with an `items` array. Each drama can use:
```json
{"id":"unique-id","title":"Drama title","genre":["Romance"],"year":2026,"description":"Synopsis","poster":"https://example.com/poster.jpg","tag":"New","episodes":12,"episodes_list":[{"title":"Episode 1","stream_url":"https://authorized-provider.example/episode.m3u8"}]}
```

Only use stream URLs that the provider authorizes for embedding or distribution. Do not bypass logins, subscriptions, DRM, age gates or regional restrictions. Confirm poster, metadata and video rights, attribution requirements, rate limits and API stability before integration. Free API access does not automatically grant content redistribution rights.

## Next steps
1. Select and verify a provider and its current API documentation.
2. Build a provider adapter that maps its response into the schema above.
3. Test playback, mobile behavior, availability and error handling.
4. Replace demo data before public launch.
