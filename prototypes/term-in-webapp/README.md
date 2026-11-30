# Local host terminal prototype

Each connection opens a fresh login shell on the machine running the bridge,
starting in that user's home directory. It uses `$SHELL` or `/bin/sh` if unset.
Docker is not required.

In separate terminals:

```sh
pnpm terminal
pnpm dev
```

Open `http://127.0.0.1:5173` (`http://localhost:5173` is also accepted).
Port 5173 must be free when starting Vite. Smoke-check:
`pwd` shows your home directory; `sleep 30` stops with Ctrl+C; `stty size`
changes after resizing the browser; closing the tab ends that shell.

The bridge listens only on `127.0.0.1:3001`; Vite proxies `/terminal` over
WebSocket. Commands have the permissions of the user running the bridge.
There is no sandbox or authentication: keep both servers on loopback and
do not expose them through a tunnel or reverse proxy.
