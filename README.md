# Datachamps Contact & Experience React Dashboard

React + Vite dashboard powered by `Contact Details.xlsx`.

## Run Locally

1. Open Command Prompt (or PowerShell using `npm.cmd`):
   ```cmd
   cd datachamps-dashboard
   npm.cmd install
   npm.cmd run dev
   ```
2. Open the local URL shown in the terminal (typically `http://localhost:5173`).
3. Use **Upload Updated Excel** in the top-right to load a newer `.xlsx` file anytime.

## Automatic GitHub Sync

- `scripts/watch-and-push.ps1` monitors workspace changes and pushes updates to `origin/main` automatically after a 3-second debounce.
- Managed via Windows Task Scheduler (`DatachampsDashboardAutoPush`).
