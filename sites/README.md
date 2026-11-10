## Hosting surfaces

This directory contains static assets for Firebase Hosting surfaces that are
owned by the `d4da` repo but are not part of the `data.d4da.com` app build.

- `d4da-com/` powers the `d4da.com` world / systems site
- `simulatte-redirect/` powers the legacy redirect surface

Keep these folders isolated from the app's own `public/` directory. The app
uses `/data/*` paths internally, so the world site must remain a separate
hosting surface instead of sharing the same public root.

The `d4da-com/` surface also owns the hosted `doppler/` static copy used on
the world site. That copy stays here, not in the app's `public/` directory.

Refresh the hosted Doppler copy with `npm run sync:world:doppler`. World
deploys run that sync automatically before Firebase uploads the `d4da.com`
surface.

The same sync also refreshes the hosted `doe/` HTML demo surface from the
canonical `../fawn/browser/chromium/resources/` files.
