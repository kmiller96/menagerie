# Language Chat

French practice chat built with Leptos, Tailwind CSS 4, daisyUI 5, and the
[Rust AI SDK](https://aisdk.rs/). Conversations stay in memory and reset when
the app closes or reloads. Replies appear when generation finishes (no streaming).

## AI configuration

Create `.env` in the project root (see `.env.example`):

```dotenv
OPENAI_API_KEY=your-openai-api-key
OPENAI_MODEL=gpt-6-luna
```

Only the key is required; `OPENAI_MODEL` defaults to `gpt-6-luna`, matching the
original app. The key must have access to the configured model. The tutor prompt
also matches the original: beginner French, greetings, introductions, and age.

Configuration loads at desktop startup. Restart after changing it. Process
environment variables override `.env`. The app checks for `.env` in the working
directory, next to the executable, in the source project root (development only),
then in the bundled resources.

Release builds bundle the project's `.env`, so the installed app works without
the source folder or separate configuration. Rebuild to update the bundled key.
The key stays out of frontend assets and git, but **can be extracted from the
app bundle**. These builds are for personal use only; do not distribute them.

## Development

Run `cargo tauri dev` for working chat in the desktop app. `trunk serve` previews
the UI in a browser, but cannot call the Rust AI backend.
Trunk compiles `styles.css` automatically before each build, scanning Rust views
for Tailwind classes. `trunk build` also includes the generated CSS locally;
no CDN or runtime styling dependency is used.

No Node.js or npm required. The first build downloads pinned standalone Tailwind
and daisyUI tools into `target/` using `curl`; later builds reuse them offline.
This project uses Trunk, so `package.metadata.leptos.tailwind-input-file`
(a cargo-leptos setting) does not apply.

The interface follows your system’s light/dark appearance.

## Database

Tauri's SQL plugin includes SQLite and opens `sqlite:languagechat.db` at startup.
No separate SQLite installation or database server is needed. On macOS the file is:

```text
~/Library/Application Support/com.kalemiller.languagechat/languagechat.db
```

The database persists across restarts. Read and write permissions are enabled for
the main window. Leptos can access it through Tauri's `plugin:sql|select` and
`plugin:sql|execute` commands, using `sqlite:languagechat.db` as the `db` argument.
Add versioned schema migrations with `add_migrations` on the SQL plugin builder
in `src-tauri/src/lib.rs`.

Startup migrations create the `vocabulary` table with `id` (integer primary key)
and `word` (unique, non-empty text). No vocabulary UI or chat persistence yet;
conversations still stay in memory.

After restarting the updated app, inspect the table with:

```sh
sqlite3 "$HOME/Library/Application Support/com.kalemiller.languagechat/languagechat.db" '.schema vocabulary'
```

## Deploy on macOS

```sh
cargo tauri build
```

Builds the frontend and desktop app in release mode and creates a DMG installer
in `target/release/bundle/dmg/`. Open the DMG and drag `Language Chat.app` into
`Applications`. Quit the installed app before installing an update.
Requires the same tools as desktop development (`cargo tauri`, Trunk, bash, and curl)
and a configured `.env`.
The build targets your Mac’s architecture and includes your `.env` for personal
use; no signing or notarization setup is required for this local install.
