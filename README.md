# Podenco

A 3D browser game about hunting rabbits with dogs. You are the dog: an Andalusian podenco. Follow the tracks, flush the rabbit and catch it before your packmate does.

Play it at [podenco.sclebal.com](https://podenco.sclebal.com). It works with a keyboard or on a phone, in English and Spanish (`?lang=en`, `?lang=es`).

## Development

```sh
pnpm install
pnpm dev      # http://localhost:5173
pnpm test
pnpm build    # type-checks and writes dist/
```

Built with TypeScript, Vite and Three.js.

## Deployment

Cloudflare Workers Builds deploys every push to `main`, using `wrangler.jsonc`. Build command: `npm run build`. Deploy command: `npx wrangler deploy`. `dist/` is never committed.

## Credits

Third-party assets and their licences are listed in [`src/assets/LICENSES.md`](src/assets/LICENSES.md). The ones that require attribution are also credited in the game, under Settings › Credits.
