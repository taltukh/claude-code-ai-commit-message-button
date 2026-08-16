// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import Anthropic from '@anthropic-ai/sdk';
import * as vscode from 'vscode';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';
import * as fs from 'fs';

const execAsync = promisify(exec);

const CONFIG_SECTION = 'claude-code-ai-commit-message-button';
const CLAUDE_CODE_EXTENSION_ID = 'Anthropic.claude-code';
const DEFAULT_API_MODEL = 'claude-sonnet-5';
const CLI_TIMEOUT_MS = 120000;
const GIT_DIFF_MAX_BUFFER = 32 * 1024 * 1024;

type AuthMode = 'auto' | 'cli' | 'apiKey';

/**
 * Locate the Claude Code CLI. Checked in order: the explicit `cliPath` setting,
 * the binary bundled with the Claude Code extension, then PATH.
 * Returns undefined when no executable is found.
 */
async function findClaudeCli(): Promise<string | undefined> {
    const configured = vscode.workspace.getConfiguration(CONFIG_SECTION).get<string>('cliPath');
    if (configured) {
        return fs.existsSync(configured) ? configured : undefined;
    }

    const claudeCode = vscode.extensions.getExtension(CLAUDE_CODE_EXTENSION_ID);
    if (claudeCode) {
        const binary = process.platform === 'win32' ? 'claude.exe' : 'claude';
        const bundled = path.join(claudeCode.extensionPath, 'resources', 'native-binary', binary);
        if (fs.existsSync(bundled)) {
            return bundled;
        }
    }

    // `claude` is not on PATH in every install, so probe rather than assume.
    const probe = process.platform === 'win32' ? 'where claude' : 'command -v claude';
    try {
        const { stdout } = await execAsync(probe);
        return stdout.split(/\r?\n/).map(line => line.trim()).find(Boolean);
    } catch {
        return undefined;
    }
}

/**
 * Run the CLI in non-interactive mode. The diff goes on stdin because Windows
 * caps a command line at ~32k characters and real diffs go past that.
 */
function runClaudeCli(
    binary: string,
    prompt: string,
    diff: string,
    cwd: string | undefined,
    model: string
): Promise<string> {
    return new Promise((resolve, reject) => {
        const args = ['--print', prompt, '--output-format', 'text'];
        if (model) {
            args.push('--model', model);
        }
        // No tool needs to run for this; keeping them off is faster and safer.
        args.push('--allowed-tools', '');

        const child = spawn(binary, args, { cwd, windowsHide: true });

        let stdout = '';
        let stderr = '';
        let settled = false;

        const settle = (fn: () => void) => {
            if (settled) {
                return;
            }
            settled = true;
            clearTimeout(timer);
            fn();
        };

        const timer = setTimeout(() => {
            child.kill();
            settle(() => reject(new Error(`Claude CLI timed out after ${CLI_TIMEOUT_MS / 1000}s`)));
        }, CLI_TIMEOUT_MS);

        child.stdout.on('data', chunk => { stdout += chunk; });
        child.stderr.on('data', chunk => { stderr += chunk; });

        child.on('error', (error: NodeJS.ErrnoException) => {
            const hint = error.code === 'ENOENT'
                ? 'Install Claude Code, or set claude-code-ai-commit-message-button.cliPath.'
                : error.message;
            settle(() => reject(new Error(`Could not run the Claude CLI at "${binary}". ${hint}`)));
        });

        child.on('close', code => {
            settle(() => {
                if (code === 0) {
                    resolve(stdout.trim());
                } else {
                    reject(new Error(stderr.trim() || `Claude CLI exited with code ${code}`));
                }
            });
        });

        // The CLI may exit before reading all of stdin; EPIPE is not an error here.
        child.stdin.on('error', () => { /* ignore */ });
        child.stdin.end(diff);
    });
}

function createAnthropicClient(): Anthropic {
    const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
    const anthropicConfig: Record<string, unknown> = {};

    if (config.get<string>('baseUrl')) {
        anthropicConfig.baseURL = config.get<string>('baseUrl');
    }

    // apiKey is sent as x-api-key; authToken is sent as Authorization: Bearer.
    // An sk-ant-... key belongs in apiKey.
    if (config.get<string>('apiKey')) {
        anthropicConfig.apiKey = config.get<string>('apiKey');
    }

    if (config.get<string>('authToken')) {
        anthropicConfig.authToken = config.get<string>('authToken');
    }

    return new Anthropic(anthropicConfig);
}

class CommitMessageGenerator {
    async generateCommitMessage(repositoryPath?: string): Promise<string> {
        try {
            // Get configuration
            const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
            const authMode = config.get<AuthMode>('authMode') || 'auto';
            const model = config.get<string>('model') || '';
            const maxTokens = config.get<number>('maxTokens') || 200;
            const customRules = config.get<string[]>('customRules') || [];
            const commitFormat = config.get<string>('commitFormat') || 'conventional';
            const customTemplate = config.get<string>('customTemplate') || '';

            const cwd = repositoryPath || vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

            // First try to get staged changes
            let { stdout: diff } = await execAsync('git diff --cached', { cwd, maxBuffer: GIT_DIFF_MAX_BUFFER });
            let isStaged = true;

            // If no staged changes, get all changed files
            if (!diff.trim()) {
                const result = await execAsync('git diff', { cwd, maxBuffer: GIT_DIFF_MAX_BUFFER });
                diff = result.stdout;
                isStaged = false;
            }

            if (!diff.trim()) {
                throw new Error('No changes found (staged or unstaged)');
            }

            const fileType = isStaged ? 'staged files' : 'changed files';

            // Build the prompt based on configuration
            const formatRules = this.getFormatRules(commitFormat, customTemplate);
            const customRulesText = customRules.length > 0
                ? `\n\nAdditional custom rules:\n${customRules.map(rule => `- ${rule}`).join('\n')}`
                : '';
            const trailer = `${formatRules}${customRulesText}
- Do not wrap the response in code blocks or backticks
- Return plain text only`;

            const cli = authMode === 'apiKey' ? undefined : await findClaudeCli();

            if (authMode === 'cli' && !cli) {
                throw new Error(
                    'authMode is set to "cli" but no Claude CLI was found. Install Claude Code, '
                    + 'or set claude-code-ai-commit-message-button.cliPath.'
                );
            }

            if (cli) {
                // The CLI reuses the Claude Code login, so no API key is needed.
                const prompt = `write me a commit message for the ${fileType}, do not commit

The git diff is provided on stdin.

${trailer}`;
                return await runClaudeCli(cli, prompt, diff, cwd, model);
            }

            return await this.generateViaApi(fileType, diff, trailer, model, maxTokens);
        } catch (error: any) {
            throw new Error(`Failed to generate commit message: ${error.message}`);
        }
    }

    private async generateViaApi(
        fileType: string,
        diff: string,
        trailer: string,
        model: string,
        maxTokens: number
    ): Promise<string> {
        const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
        const hasConfiguredCredential = Boolean(config.get<string>('apiKey') || config.get<string>('authToken'));
        const hasEnvCredential = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

        if (!hasConfiguredCredential && !hasEnvCredential) {
            throw new Error(
                'No Claude CLI was found and no API credentials are set. Install Claude Code to use '
                + 'your existing login, or set claude-code-ai-commit-message-button.apiKey. '
                + 'Note that on Windows, VS Code does not read environment variables from your shell '
                + 'profile — ANTHROPIC_API_KEY must be a user or system variable and VS Code must be '
                + 'restarted afterwards.'
            );
        }

        const anthropic = createAnthropicClient();

        const response = await anthropic.messages.create({
            model: model || DEFAULT_API_MODEL,
            max_tokens: maxTokens,
            messages: [{
                role: 'user',
                content: `write me a commit message for the ${fileType}, do not commit

Git diff:
${diff}

${trailer}`
            }]
        });

        const textContent = response.content.find(block => block.type === 'text');
        return textContent ? (textContent as any).text : 'Unable to generate commit message';
    }

    private getFormatRules(commitFormat: string, customTemplate: string): string {
        switch (commitFormat) {
            case 'conventional':
                return `Rules:
- Use conventional commit format
- Keep under 72 characters for the first line
- Be specific and clear
- Common types: feat, fix, docs, style, refactor, test, chore`;
            case 'angular':
                return `Rules:
- Use Angular commit format: <type>(<scope>): <description>
- Types: build, ci, docs, feat, fix, perf, refactor, style, test
- Keep under 100 characters for the first line
- Use imperative mood`;
            case 'custom':
                return customTemplate ? `Rules:
- Follow this custom template: ${customTemplate}
- Be specific and clear` : `Rules:
- Use conventional commit format
- Keep under 72 characters for the first line
- Be specific and clear`;
            default:
                return `Rules:
- Use conventional commit format
- Keep under 72 characters for the first line
- Be specific and clear
- Common types: feat, fix, docs, style, refactor, test, chore`;
        }
    }
}

// This method is called when your extension is activated
// Your extension is activated the very first time the command is executed
export function activate(context: vscode.ExtensionContext) {

	// Use the console to output diagnostic information (console.log) and errors (console.error)
	// This line of code will only be executed once when your extension is activated
	console.log('Congratulations, your extension "claude-code-ai-commit-message-button" is now active!');

	const createCommitDisposable = vscode.commands.registerCommand('claude-code-ai-commit-message-button.createCommitMessage', async (uri?: vscode.Uri) => {
		try {
            const generator = new CommitMessageGenerator();

            // Get the Git extension and find the right repository
            const gitExtension = vscode.extensions.getExtension('vscode.git')?.exports;
            if (!gitExtension) {
                vscode.window.showErrorMessage('Git extension not available');
                return;
            }

            const git = gitExtension.getAPI(1);
            let targetRepo;

            // If uri is provided, find the repo that contains this path
            if (uri) {
                targetRepo = git.repositories.find((repo: any) => {
                    const uriPath = (uri as any).rootUri?.fsPath || uri.path;
                    console.log('Comparing:', uriPath, 'with repo:', repo.rootUri.fsPath);
                    return uriPath && uriPath.startsWith(repo.rootUri.fsPath);
                });

                if (!targetRepo) {
                    console.log('No matching repo found for URI, available repos:');
                    git.repositories.forEach((repo: any, index: number) => {
                        console.log(`  Repo ${index}: ${repo.rootUri.fsPath}`);
                    });
                }
            }

            // If no specific repo found, let user choose or use the first one
            if (!targetRepo) {
                if (git.repositories.length > 1) {
                    interface RepoItem {
                        label: string;
                        repo: any;
                    }

                    const repoItems: RepoItem[] = git.repositories.map((repo: any) => ({
                        label: repo.rootUri.fsPath,
                        repo: repo
                    }));

                    const selected = await vscode.window.showQuickPick(repoItems, {
                        placeHolder: 'Select repository'
                    });

                    if (!selected) {
                        return;
                    }
                    targetRepo = selected.repo;
                } else if (git.repositories.length === 1) {
                    targetRepo = git.repositories[0];
                } else {
                    vscode.window.showErrorMessage('No Git repository found');
                    return;
                }
            }

            // Show progress
            const commitMessage = await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: "Generating commit message...",
                cancellable: false
            }, async () => {
                return await generator.generateCommitMessage(targetRepo.rootUri.fsPath);
            });

            if (commitMessage) {
                // Set the commit message in the specific repository's input box
                targetRepo.inputBox.value = commitMessage;
                vscode.window.showInformationMessage(`Commit message set for ${targetRepo.rootUri.fsPath}!`);
            }

        } catch (error: any) {
            vscode.window.showErrorMessage(`Error: ${error.message}`);
        }
	});

	context.subscriptions.push(createCommitDisposable);
}

// This method is called when your extension is deactivated
export function deactivate() {}
