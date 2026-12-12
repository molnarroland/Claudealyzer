# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-12

### Added

- **Advisor support** (Claude Code): when a prompt asks a second model for advice, the call is shown as a step with the
  advisor's model, tokens, cost and advice (when the transcript has it in readable form). Prompts that ran on more than
  one model list them, and the usage panel splits cost per model for a turn and a subagent too. The session analysis,
  cost explanation, CSV and Markdown exports include the advisor's share.
- New insight rule **Expensive advisor**, with an editable threshold (40% of the session's cost).
- The sidebar and the usage panel can be resized; the sidebar can be hidden (<kbd>⌘⌥S</kbd>).

### Changed

- **New layout.** The sidebar is search, a short Library of views across projects, and the project tree. A project opens
  its dashboard and a session opens its chat, with Chat, Analysis and Cost as a switch in the toolbar. There is one toolbar
  instead of two, and the filters moved to a bar that can be hidden (<kbd>⌘⌥F</kbd>).
- Overview, Calendar and Insight trends share one All projects / This project choice. Overview now starts with all projects.

- Spartan Native updated to 0.2.2 (the Wails host adapter stays at 0.2.1, its latest version). Error text uses the new
  danger text color, which is easier to read in dark mode.
- Dependencies updated, including Angular 22.3, Spartan NG 1.11, ng-icons 36 and SQLite 1.64.

### Fixed

- Sessions that used an advisor were priced too low, because the advisor's tokens were left out, and their peak context was
  up to twice too high. History is read again once on first start to correct this.

## [0.2.0] - 2026-11-22

### Added

- **OpenCode** support: reads `opencode.db` (both table layouts) and the older `storage/` JSON folders, read-only.
  Child sessions become subagents; OpenCode's own cost total is shown next to the estimate.
- **Search** across every transcript (prompts, answers, commands, file paths, tool calls), grouped by session, with
  phrase matching and a kind filter. <kbd>⌘K</kbd>, the title-bar button, or Enter in the sidebar's project filter.
- **Model and date filters** in the title bar, applied to the project tree, Overview, the dashboards, Compare, Trends and Search.
- **Export**: a session as Markdown or JSON (or Markdown to the clipboard), sessions as CSV, daily usage as CSV.
- **Project dashboard**: cost over time by day or week, top sessions, most-edited files, recurring findings, cost per model.
- **Compare**: two sessions, or two periods (this vs last week or month, custom ranges), with better/worse changes,
  findings per rule and cost per model. *Compare with…* in the sidebar's context menu.
- **Insight trends**: per week, the share of sessions with findings, their estimated impact, and each rule's trend
  (last 4 weeks against the 4 before).
- **Budgets & limits**: daily, weekly and monthly budgets per scope (list price or what you pay) with a projection;
  subscription 5-hour windows and weeks rebuilt from history, with optional limits per source.
- **Alerts** for budgets, limits and expensive sessions, in the app and optionally as system notifications.

### Changed

- The agent filter in the title bar is now a menu, to leave room for the new filters.
- Session summaries now keep hourly cost, per-rule finding counts and edited files; the cache is rebuilt once on first start.

## [0.1.1] - 2026-11-18

### Changed

- Sessions now live in the sidebar as a project tree: projects are folders, their sessions are leaves. Sessions
  load when a project is expanded and reload together when the sort or filters change. The separate sessions
  column in History is gone.
- Spartan Native updated to 0.2.1, now pulled from npm and GitHub instead of vendored tarballs.
- Website and README screenshots converted to WebP and remade to show the new sidebar tree.
- Smaller macOS DMG background and file icon, with SVG sources added.

### Added

- Screenshot tooling in `scripts/screenshots/`: generates mock Claude Code, Codex and Gemini history, drives the
  app with Playwright and writes WebP to `docs/images`. Fails if a real filesystem path shows up in the UI.

## [0.1.0] - 2026-11-12

First public release.

### Added

- Desktop app built with Go + Wails v3 and an Angular / Spartan Native frontend with native looks for macOS,
  Windows and Linux.
- Read-only, local adapters for **Claude Code** (multiple profiles), **Codex CLI / Desktop** and **Gemini CLI**.
  OpenCode is detected but not read yet.
- Screens: History, Step detail, Session analysis, Overview, Calendar, Cost explained, Sources & settings.
- Insight rules with severity and estimated dollar impact; editable thresholds.
- Versioned pricing table and per-source billing (API key, subscription, team seat, free tier).
- Per-arch and universal macOS packaging tasks; cross-arch Linux Docker builds.
- Project website on GitHub Pages (`docs/`).
- MIT license, contributing guide, security policy, code of conduct, issue and PR templates.

### Fixed

- Session list selection highlight and row overlap.
- Output preview rendering as an ellipse on pill-radius skins.

[Unreleased]: https://github.com/molnarroland/Claudealyzer/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/molnarroland/Claudealyzer/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/molnarroland/Claudealyzer/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/molnarroland/Claudealyzer/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/molnarroland/Claudealyzer/releases/tag/v0.1.0
