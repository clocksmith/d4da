# Hosting surfaces

Static files for the Firebase Hosting surfaces that are not part of the
`data.d4da.com` app build. Keep them out of the app's `public/`: the app uses
`/data/*` paths internally, so the two must not share a public root.

- `d4da-com/` is the `d4da.com` site
- `simulatte-redirect/` is the retained legacy redirect

What each folder holds, where synced copies come from and how to publish are in
[hosting surfaces](../docs/hosting-surfaces.doc.jsonl).
