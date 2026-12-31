# tectonic-website

The clan website: SvelteKit, reading and writing through tectonic-api.

## Branches

- **main**: Development. Changes land through pull requests once CI passes. Railway deploys it to the development environment.
- **production**: Deployed version of the site (Railway autodeploys it). Release by fast-forwarding it to main: `git push origin main:production`. To roll back, note the hash `production` is at before releasing and force-push it back: `git push -f origin <hash>:production`.

## Running locally

```sh
npm install
cp .env.example .env   # fill in the values
npm run dev
```

`npm run check` and `npm run build` are what CI runs.
