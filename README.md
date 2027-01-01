# DramaShort — Chinese Short Drama Hub

Responsive short-drama discovery catalogue powered by a Cloudflare Worker and the DramaBos API.

## Redesign & SEO notes (this change)
- Full visual redesign: a "marquee / film-strip" direction — condensed display type (Big Shoulders Display + Inter), three purposeful accent colors instead of a single flat tint, true 2:3 movie-poster card ratios with in-image hover reveal, a functional genre filter rail, and real static "How it works" / FAQ sections instead of decorative filler.
- SEO essentials: `robots.txt`, a dynamic `/sitemap.xml` (homepage + every drama currently visible in DramaBox's own latest/trending shelves, capped at 300 URLs), per-page `<title>`/meta description/canonical/Open Graph, `WebSite` + `FAQPage` JSON-LD on the homepage.
- Deeper fix — real per-drama URLs: drama cards are now genuine `<a href="/drama/{id}">` links (not just `onclick` divs). Visiting `/drama/:id` directly (or as a crawler) hits a new Worker route that server-renders that drama's real title, synopsis, genre tags and episode list (with lock status) straight into the HTML — plus `CreativeWorkSeries` + `BreadcrumbList` JSON-LD and per-drama Open Graph/canonical tags — before any client JS runs. The same `app.js` then hydrates that page into the interactive player. Previously the whole site was a single client-rendered page with no indexable per-drama content.
- Locked-episode handling is unchanged: the Worker still returns `403` for locked episodes and the UI still disables them. This project intentionally does not attempt to unlock or bypass provider paywalls — see "Rights and content restrictions" below.

## Streaming-style layout
- **Spotlight drama** replaces the old banner: a rotating slider (pauses on hover/focus, no auto-rotate with reduced motion) built from DramaBox's featured list.
- **Genre bar** is sticky and built from the tags DramaBox actually returns, matched exactly, instead of a hard-coded list.
- **Carousels**: one row per DramaBox shelf (Trending first) plus rows for the most popular genres, each with arrows and "See all". Choosing a genre or searching switches to a poster grid.
- **Similar dramas** row under the video player, ranked by shared genre tags.
- `/api/catalog` now also returns `featured` and `shelves` next to the existing `items`.

## Deploying without the custom domain (current state)
`wrangler.toml` currently has **no `[[routes]]` block**, and `workers_dev = true` is set explicitly. This was a deliberate, temporary step: every deploy with a `droidhubph.online` route was failing because that domain isn't set up as a zone on the Cloudflare account this project deploys to yet (see errors and history below), so the route was pulled out to get a working deploy and a reachable test URL (`https://chinese-short-drama-hub.<your-subdomain>.workers.dev`) while the domain/DNS side gets sorted out separately.

Once the zone setup below is done, add back a routes block (adjust the subdomain name if you'd rather not use `drama.`):
```toml
[[routes]]
pattern = "drama.droidhubph.online"
custom_domain = true
zone_name = "droidhubph.online"
```
and optionally set `workers_dev = false` again if you don't want the `.workers.dev` URL to stay publicly reachable alongside the custom domain.

## Connecting the droidhubph.online domain
The root of `droidhubph.online` currently runs a different, existing website that needs to keep working, so this project should be routed to a **subdomain** (`drama.` by default) instead of the apex.

**One-time setup, before the first deploy of this route can succeed:**
1. `droidhubph.online` must exist as a **zone** in the Cloudflare account this project deploys to (Custom Domain routes are per-account; zones are per root domain, even for a subdomain route). In the dashboard: **Add a site** → enter `droidhubph.online` → pick the Free plan. Cloudflare will scan and import the domain's existing DNS records.
2. **Before changing anything at the registrar**, double-check Cloudflare's scan picked up every DNS record the *existing* site on the root domain relies on (A/AAAA/CNAME/MX/TXT, etc.) — switching nameservers moves *all* DNS for the domain to Cloudflare, not just this project's. If something looks missing, add it manually in Cloudflare's DNS tab before proceeding.
3. At your domain registrar, change `droidhubph.online`'s nameservers to the two Cloudflare gives you for this zone.
4. Wait for Cloudflare to show the zone as **Active** (usually minutes, sometimes longer).
5. Re-run `npx wrangler deploy`. Cloudflare will attach `drama.droidhubph.online` as a Custom Domain automatically — it manages the DNS record for that subdomain itself; the existing root/`www` records you kept in step 2 are untouched.

If deploy still reports a conflict, that subdomain is likely already attached to a different Worker or Pages project in this account — detach it there first, or add it manually from the dashboard instead: **Workers & Pages → this Worker → Settings → Domains & Routes → Add → Custom Domain**.

Once live, submit `https://drama.droidhubph.online/sitemap.xml` in Google Search Console / Bing Webmaster Tools.

## Current integration
- Provider search: DramaBox, ReelShort, StarShort, ShortMax, FlickReels, DramaBite, FreeReels, Melolo and HappyShort.
- Drama details and episode lists.
- Episode lock status where the upstream provider supplies it.
- API credentials are read by the Worker only; they are never included in browser JavaScript.
- Video playback is intentionally not enabled until the relevant content owner/provider confirms that embedding or distribution is authorized.

## Configure DramaBos
The Worker calls `https://dramabos.live`. The public documentation currently describes a free tier of 1,000 requests/month. Its homepage and API docs differ on whether an API key is required, so test the public no-key mode first. If your account requires a key, add it as a Cloudflare Worker secret named `DRAMABOS_API_KEY` (never commit it to GitHub).

With Wrangler:
```sh
npx wrangler secret put DRAMABOS_API_KEY
```
Paste the key when prompted. Or add a Worker secret with the same name in the Cloudflare dashboard.

## API routes
- `GET /api/health`
- `GET /api/search?provider=dramabox&q=love`
- `GET /api/detail?provider=dramabox&id=DRAMA_ID`
- `GET /api/episodes?provider=dramabox&id=DRAMA_ID`

Supported provider values: `dramabox`, `reelshort`, `starshort`, `shortmax`, `flickreels`, `dramabite`, `freereels`, `melolo`, `happyshort`.

## Deployment
Deploy the Worker with Wrangler from the repository root. The `wrangler.toml` file serves static assets and routes `/api/*` through `worker/index.js`.

## Rights and content restrictions
DramaBos states that third-party drama titles, descriptions, images and streams belong to their respective copyright owners. An API listing or stream URL is not, by itself, proof that a site owner has permission to publicly embed or redistribute that content. Do not bypass login, subscription, DRM, age, or regional restrictions. Confirm permissions with the provider and relevant rights holders before enabling playback or public distribution.

## API references
- https://dramabos.live/docs/
- https://dramabos.live/docs/search-api/
- https://dramabos.live/docs/drama-api/
- https://dramabos.live/docs/episode-api/
- https://dramabos.live/terms-of-service/
