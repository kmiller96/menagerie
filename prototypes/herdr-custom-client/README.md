# Herdr agent viewer prototype

A throwaway local browser client for [herdr-core](https://herdr.dev/core/). List agents, start a new session, and interact with it in a [wterm](https://wterm.dev/) terminal. The browser never connects directly to a PTY; Core handles launching, output, and input.

## Run locally

1. Install [herdr-core](https://herdr.dev/core/) and make sure `hc` is on `PATH`. To start an agent from the app, install OpenCode, Claude Code, or Codex so Core can find its command (`opencode`, `claude`, or `codex`).
2. Run `pnpm install` and `pnpm dev`. The bridge runs only in the local dev server, not in the static build.
3. Open the local URL Vite prints. Choose **New session** and keep **Shell** selected to open your default shell in wterm, or choose an agent shortcut. Click inside the terminal to type or paste and press Enter.

To end a session, select it and choose **Delete session**. This stops the running program and removes its terminal history from Core. It does not delete project files.

If `hc` is not on `PATH`, run `HC_BIN=/path/to/herdr-core pnpm dev`. For a non-default Core socket, pass `HC_SOCKET` when starting Vite.

Set a working directory when creating a session to start it in a particular project. If left blank, it starts where you ran Vite.

Core discovers existing agents from the status they report via OSC 7501. Sessions started from the app appear even before they report status. Terminal connections are local-only. The selected session is resized to fit the browser pane, which can also change its size in another attached client.

No agents to try? Start a short-lived demo that reports status and emits one line per second:

```sh
hc run --bg --no-parent --name demo-agent -- sh -c '
  printf "\033]7501;state=working:app=demo-agent\033\\"
  i=1
  while [ "$i" -le 60 ]; do
    printf "Demo line %s\n" "$i"
    i=$((i + 1))
    sleep 1
  done
'
```
