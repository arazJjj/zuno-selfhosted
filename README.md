# Zuno Phoenix, a Rust client for Zuno (based on Fluxer, AGPL-3.0)

Zuno Phoenix is a small, native Android chat client for **Zuno**, a self-hosted chat server built on
[Fluxer](https://github.com/fluxerapp/fluxer). It is written entirely in Rust with a
[Slint](https://slint.dev) UI (Android backend, OpenGL ES renderer): no WebView, no Tauri, no Electron.
The idea follows Discord's "Project Phoenix": open fast, stay light on memory.

* App name: **Zuno Phoenix**, package `chat.zuno.phoenix`
* Default server: `https://zunochat-app.onrender.com/` (one constant, `DEFAULT_SERVER` in `src/api.rs`;
  editable on the sign-in screen)
* Dark theme with the Phoenix red accent `#D0422C`

## Features (v1)

- First-launch "Welcome to Zuno Phoenix" screen
- Email + password sign-in; a clear message when the account needs MFA (MFA itself isn't supported yet)
- Session token saved in the app's private storage; reopening the app goes straight to your chats
- Server (guild) list, channel list (grouped by category), direct messages
- Message history, 50 at a time, with "Load older messages"
- Sending messages (shown instantly, confirmed by the server)
- Live updates over the Fluxer gateway (new, edited and deleted messages)
- Log out (revokes the token on the server)

Everything loads lazily: channels when you open a server, messages when you open a channel.
Lists are virtualised. There are no heavy animations.

## How it talks to Zuno

All routes and payloads are taken from the Fluxer source, not guessed:

| What | Where in Fluxer |
| --- | --- |
| Discover API + gateway URLs: `GET /.well-known/fluxer` | instance config |
| API mounted at `<endpoints.api>/v1` | `fluxer_api/src/api/App.ts` |
| `Authorization: <token>` (raw session token, no scheme) | `fluxer_api/src/api/middleware/UserMiddleware.ts` |
| `POST /auth/login` `{email, password}` -> `{token, user_id, user}` or `{mfa: true, ticket, ...}` | `AuthController.ts`, `AuthSchemas.ts` |
| `POST /auth/logout` | `AuthController.ts` |
| `GET /users/@me/guilds` | `GuildBaseController.ts` |
| `GET /users/@me/channels` | `UserChannelController.ts` |
| `GET /guilds/:id/channels` | `GuildChannelController.ts` |
| `GET/POST /channels/:id/messages` (`limit` 1-100, `before`; `{content, nonce}`) | `MessageController.ts`, `MessageRequestSchemas.ts` |
| Gateway `wss://.../gateway?v=1&encoding=json`; HELLO op 10, IDENTIFY op 2 `{token, properties:{os,browser,device}}`, heartbeat op 1, dispatch op 0, lazy request op 14 | `fluxer_gateway/src/fluxer_gateway/gateway/*.gleam`, `session/subscriptions.gleam` |

## Building

GitHub Actions (`.github/workflows/phoenix-android.yml`) builds an arm64-v8a release APK on every push
to `phoenix-rust`:

1. `cargo ndk -t arm64-v8a --platform 26 -o android/app/src/main/jniLibs build --release`
2. `gradle -p android assembleRelease` packages it in a `NativeActivity` app with the launcher icons
3. The APK is attached to a `zuno-phoenix-N` prerelease

The APK is signed with a **throwaway** key committed at `android/app/phoenix-release.p12`
(password `android`). It is fine for side-loading; use your own key for anything public.

## License

AGPL-3.0-or-later, like Fluxer. See `LICENSE`.
