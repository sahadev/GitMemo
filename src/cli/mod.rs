use clap::{Parser, Subcommand};

#[derive(Parser)]
#[command(
    name = "gitmemo",
    about = "Capture temporary information into a Git-native personal knowledge system",
    version = env!("CARGO_PKG_VERSION"),
    disable_version_flag = true
)]
pub struct Cli {
    /// Print version (same as -V / --version; clap default is only -V, many users type -v)
    #[arg(
        short = 'v',
        visible_short_alias = 'V',
        long = "version",
        global = true,
        action = clap::ArgAction::Version
    )]
    _version: Option<bool>,

    #[command(subcommand)]
    pub command: Commands,
}

#[derive(Subcommand)]
pub enum Commands {
    /// Initialize: create Git repo, inject editor configs
    Init {
        /// Git remote URL (interactive if omitted)
        #[arg(long)]
        git_url: Option<String>,

        /// Use an existing local repo (creates symlink to ~/.gitmemo)
        #[arg(long)]
        path: Option<String>,

        /// Skip MCP server registration
        #[arg(long)]
        no_mcp: bool,

        /// Target editor: claude, cursor, codex, opencode, or all (interactive if omitted)
        #[arg(long)]
        editor: Option<String>,

        /// Language: en or zh (interactive if omitted)
        #[arg(long)]
        lang: Option<String>,
    },

    /// Remove injected configs (keeps data by default)
    Uninstall {
        /// Also delete ~/.gitmemo/ data
        #[arg(long)]
        remove_data: bool,
    },

    /// Create a scratch note
    Note {
        /// Note content
        content: String,
    },

    /// Create or append to a manual
    Manual {
        /// Manual title
        title: String,

        /// Content body (opens editor if omitted; omit frontmatter and top-level title)
        content: Option<String>,

        /// Append to existing manual instead of creating new
        #[arg(long)]
        append: bool,
    },

    /// Search conversations and notes
    Search {
        /// Search query
        query: String,

        /// Filter by type: all, conversation, note
        #[arg(long, default_value = "all")]
        r#type: String,

        /// Max results
        #[arg(long, default_value = "10")]
        limit: usize,
    },

    /// List recent conversations
    Recent {
        /// Number of results
        #[arg(long, default_value = "10")]
        limit: usize,

        /// Days to look back
        #[arg(long, default_value = "7")]
        days: u32,
    },

    /// Show statistics
    Stats,

    /// Rebuild search index
    Reindex,

    /// Start MCP server (called by Claude Code, not user)
    #[command(hide = true)]
    McpServe,

    /// Show config and sync status
    Status,

    /// Sync local changes to Git (commit + push)
    Sync,

    /// Show unpushed commits
    Unpushed,

    /// Show or set the sync branch (e.g. `gitmemo branch main`)
    Branch {
        /// Branch name to set. Omit to show current branch.
        name: Option<String>,
    },

    /// Show, set, or remove the remote Git repository
    Remote {
        /// Remote URL to set. Omit to show current remote.
        url: Option<String>,

        /// Remove remote and switch to local-only mode
        #[arg(long)]
        remove: bool,
    },

    /// Capture conversations from Claude Code and Codex session logs
    #[command(version)]
    Capture {
        /// Only capture sessions from a specific project path
        #[arg(long)]
        project: Option<String>,

        /// Show what would be captured without writing
        #[arg(long)]
        dry_run: bool,

        /// Suppress output (for use in hooks)
        #[arg(long)]
        quiet: bool,
    },

    /// Sign in with real OAuth (GitHub Device Flow / Gitee Authorization Code)
    #[command(version)]
    Auth {
        #[command(subcommand)]
        action: AuthAction,
    },

    /// Inspect repository, state directory, OAuth and index health (read-only)
    #[command(version)]
    Doctor,

    /// Migrate 1.0 repository config / state directory to the 1.5 layout
    #[command(version)]
    Migrate {
        /// Show what would change without writing anything
        #[arg(long)]
        dry_run: bool,

        /// Restore the latest pre-1.5 config backup and move state back to ~/.gitmemo/.metadata
        #[arg(long)]
        rollback: bool,
    },

    /// Upgrade gitmemo to the latest version
    Upgrade {
        /// Show available version without installing
        #[arg(long)]
        check: bool,
    },
}

#[derive(Subcommand)]
pub enum AuthAction {
    /// Sign in with GitHub OAuth App Device Flow
    #[command(version)]
    Github {
        /// GitHub OAuth App Client ID (or env GITMEMO_GITHUB_CLIENT_ID)
        #[arg(long)]
        client_id: Option<String>,

        /// Private repository name to discover (or create with --create-repo)
        #[arg(long, default_value = "gitmemo-data")]
        repo: String,

        /// Create the private repository when none is found
        #[arg(long)]
        create_repo: bool,

        /// Print the verification URL instead of opening a browser
        #[arg(long)]
        no_browser: bool,
    },

    /// Sign in with Gitee OAuth Authorization Code + 127.0.0.1 loopback callback
    #[command(version)]
    Gitee {
        /// Gitee OAuth App Client ID (or env GITMEMO_GITEE_CLIENT_ID)
        #[arg(long)]
        client_id: Option<String>,

        /// Loopback bind address; must match the registered callback host:port
        #[arg(long, default_value = "127.0.0.1:8787")]
        callback_bind: String,

        /// Private repository name to discover (or create with --create-repo)
        #[arg(long, default_value = "gitmemo-data")]
        repo: String,

        /// Create the private repository when none is found
        #[arg(long)]
        create_repo: bool,

        /// Print the authorization URL instead of opening a browser
        #[arg(long)]
        no_browser: bool,

        /// Seconds to wait for the browser callback
        #[arg(long, default_value_t = 300)]
        timeout_secs: u64,
    },

    /// Show which OAuth providers have stored tokens (never prints tokens)
    #[command(version)]
    Status,

    /// Remove stored OAuth tokens
    #[command(version)]
    Logout {
        /// Provider to remove: github or gitee (defaults to both)
        #[arg(long)]
        provider: Option<String>,
    },
}
