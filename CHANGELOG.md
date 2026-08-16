# Change Log

All notable changes to the "claude-code-ai-commit-message-button" extension will be documented in this file.

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [Unreleased]

### Added

- Claude Code CLI backend. When a CLI is available the extension shells out to `claude --print` instead of calling the API, reusing your existing Claude Code login — no API key required. Controlled by the new `authMode` setting (`auto` by default) and `cliPath`.
- `apiKey` setting, sent as `x-api-key`. Previously only `authToken` existed, which the SDK sends as `Authorization: Bearer` — the wrong header for an `sk-ant-...` key.

### Fixed

- Default model was `claude-4-sonnet`, which is not a valid model id and returned a 404. The setting now defaults to empty, letting each backend pick its own default.
- `git diff` no longer fails with `ENOBUFS` on large diffs (the default 1 MB `exec` buffer was not raised).
- Missing credentials produced the raw SDK error `Could not resolve authentication method`. The extension now explains what to configure, including the Windows caveat that VS Code does not read environment variables from the shell profile.

- Initial release