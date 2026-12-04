# Power Apps Code App

Roughly following this tutorial: https://www.youtube.com/watch?v=vI7csoOe7-4

## Quickstart

```bash
pnpm dev
```

## Power Apps CLI

```sh
pnpm pa app init
```

## Release

From the app directory, run:

```bash
pnpm deploy
```

This runs `pnpm build` to check the TypeScript code and create a production bundle with Vite. If the build succeeds, `pnpm push` runs `pa app push` to publish the bundle to the app's configured Power Apps environment.
