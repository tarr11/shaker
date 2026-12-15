# Soundlab MCP adapter

Use this download with a trusted running Soundlab server. It contains the adapter source, a dependency lockfile, tests and an optional agent skill. Install Node.js 22 or newer and npm on the computer where your agent runs. No Rust installation is needed for this adapter.

1. Unzip and open a terminal inside soundlab-mcp.
2. Substitute your Studio address in the following command. Use its origin without /api or a trailing path. Choose a folder for your sound files.

```sh
npm run setup:mcp -- ./sounds --url https://your-studio-host
```

3. Add the printed JSON or TOML entry to your agent configuration. Keep the unzipped directory in place. Setup tests the connection without editing agent settings. If you move the folder, repeat setup to get updated paths.

The adapter installs dependencies from npm. During use, your configured host receives the designs, imported geometry and recordings you choose to process. The adapter writes returned files and run summaries to the local sound folder. Keep sensitive material on a system you trust. The server must be reachable directly by your agent. A browser sign-in cannot be reused by the adapter.

For game projects append `--project /path/to/game` to setup. Ask your agent to scan with soundlab_discover, check the proposed hooks and use soundlab_game. The scan supports JS, TS, JSX, TSX, inline HTML and common C++, C# and GDScript callback definitions. The adapter reads source locally and returns a report to your agent including paths and symbols. Without --project the scan only sees the sound folder.

Try asking your agent to make three lengths of brass bar using soundlab_variations and return the listening page. Tell it which letter to export. Use soundlab_history to recover a previous take. The optional skills/soundlab folder contains the workflow guide.

For troubleshooting run the same command with --check to skip installation. The /agents and /openapi.json pages on the Studio server describe all operations.
