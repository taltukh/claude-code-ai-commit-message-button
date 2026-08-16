# Claude Code AI Commit Message Button

A VS Code extension that adds an AI-powered sparkle button ✨ to your Git panel for generating intelligent commit messages using Claude AI.

![Sparkle button in Git panel](screenshots/sparkle-button-demo.png)

## Features

- **One-click commit message generation**: Add a sparkle button directly in VS Code's Git panel
- **Powered by Claude AI**: Uses Anthropic's Claude to analyze your changes and generate meaningful commit messages
- **Context-aware**: Analyzes your git diff to understand what changes were made
- **Smart formatting**: Generates properly formatted conventional commit messages
- **Seamless integration**: Works directly with VS Code's built-in Git interface

## Requirements

- VS Code 1.103.0 or higher
- Git repository initialized in your workspace
- Internet connection for AI generation
- A way to reach Claude — either of:
  - **Claude Code** ([CLI](https://docs.anthropic.com/en/docs/claude-code/quickstart) or the [VS Code extension](https://marketplace.visualstudio.com/items?itemName=Anthropic.claude-code)), which reuses your existing login — **no API key needed**, or
  - an **Anthropic API key** from [the console](https://console.anthropic.com/), set via the `apiKey` setting or the `ANTHROPIC_API_KEY` environment variable

By default the extension auto-detects the Claude Code CLI and falls back to the API only if none is found.

> **Windows note:** VS Code does not import environment variables from your shell profile on Windows. If you rely on `ANTHROPIC_API_KEY`, it must be set as a user or system variable and VS Code restarted afterwards — a variable exported in a terminal or in `$PROFILE` will not be visible to the extension. Using Claude Code avoids this entirely.

## Installation

1. Install the extension from the VS Code Marketplace
2. Open a project with a Git repository
3. Look for the sparkle ✨ button in your Git panel

## How to Use

1. Make some changes to your code
2. Stage your changes in VS Code's Git panel
3. Click the sparkle ✨ button next to the commit message input
4. The extension will analyze your changes and generate a commit message
5. Review and edit the generated message if needed
6. Commit your changes

## Extension Settings

This extension contributes the following settings:

* `claude-code-ai-commit-message-button.authMode`: `auto` (default), `cli`, or `apiKey`. `auto` uses the Claude Code CLI when one is available and falls back to the Anthropic API otherwise
* `claude-code-ai-commit-message-button.cliPath`: Path to the Claude Code CLI (optional - auto-detected from the Claude Code extension or PATH)
* `claude-code-ai-commit-message-button.apiKey`: Your Anthropic API key, sent as `x-api-key` (optional - can also use the ANTHROPIC_API_KEY environment variable)
* `claude-code-ai-commit-message-button.authToken`: OAuth bearer token, sent as `Authorization: Bearer` (optional - can also use the ANTHROPIC_AUTH_TOKEN environment variable). For an API key, use `apiKey` instead
* `claude-code-ai-commit-message-button.baseUrl`: Base URL for Anthropic API (optional - can also use ANTHROPIC_BASE_URL environment variable)
* `claude-code-ai-commit-message-button.model`: Claude model to use. Leave empty for the default; the CLI also accepts aliases such as `sonnet` or `opus`
* `claude-code-ai-commit-message-button.maxTokens`: Maximum tokens for response, API mode only (default: 200)

## Privacy & Security

- Your code changes are sent to Anthropic for analysis — via the Claude Code CLI, or directly to the API
- No code is stored permanently - only used for generating the commit message
- Credentials are stored in VS Code's settings; in CLI mode no credential is stored by this extension at all
- The diff is passed to the CLI on stdin, never on the command line, so it does not appear in process listings

## Release Notes

### 0.0.1

Initial release featuring:
- Sparkle button integration in Git panel
- Claude AI-powered commit message generation
- Basic configuration options

## Contributing

Found a bug or have a feature request? Please open an issue on our [GitHub repository](https://github.com/taltukh/claude-code-ai-commit-message-button).

## License

MIT License - see LICENSE file for details.

**Enjoy smarter commits with AI! ✨**
