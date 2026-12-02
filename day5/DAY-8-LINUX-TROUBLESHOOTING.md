# Day 8 – Linux Troubleshooting

## Objective and application

This exercise uses Linux commands to inspect the Job Application Tracker's process, disk use, port, permissions, and logs, then diagnose a port conflict.

The existing tracker in `day5` is a React 19 frontend served by Vite. Its application data and reminders are held in browser memory; there is **no backend server or API**. Vite's default development port is **5173**; `vite.config.js` does not override it. Use `--strictPort` in the exercise so Vite reports a conflict rather than silently selecting a different port.

## Environment and actual result

The host is Windows. `C:\Windows\System32\wsl.exe` is present, but both `wsl --status` and `wsl --list --quiet` were denied by the sandbox. The observed message was:

```text
WSL executable: C:\Windows\system32\wsl.exe
Access is denied.
Error code: Wsl/E_ACCESSDENIED
```

No Linux distribution was identified, and Linux commands, the port-conflict scenario, and a Linux service restart could not be run. No Linux outputs or PIDs are fabricated below. WSL must be made accessible before collecting the requested Linux evidence.

## Five Linux command groups

These are the five command groups to run from the project directory in WSL. They were **not executed** in this environment because WSL access was denied.

| Command | Purpose | Example output / observation |
|---|---|---|
| `ps -eo pid,ppid,comm,args` | List processes and inspect the Vite/Node process and its PID. | Not executed; WSL returned `Wsl/E_ACCESSDENIED`. |
| `df -h . && du -sh .` | Show filesystem used/free space and the project directory size. | Not executed; WSL returned `Wsl/E_ACCESSDENIED`. |
| `ss -ltnp 'sport = :5173'` | Show listeners on the app's Vite port and, when permitted, the owning PID/program. | Not executed; WSL returned `Wsl/E_ACCESSDENIED`. |
| `ls -ld .; ls -l package.json` | Inspect directory and manifest permissions (`r` read, `w` write, `x` traverse/execute). | Not executed; WSL returned `Wsl/E_ACCESSDENIED`. |
| `tail -n 50 /tmp/day8-tracker.log` | Read the last 50 lines of a captured Vite startup log. | Not executed; WSL returned `Wsl/E_ACCESSDENIED`. |

`ps`/`top` help find duplicate Node processes. `df`/`du` help distinguish a full filesystem from a large project. `ss` identifies listeners; two services cannot bind the same address/port at once. `ls` helps diagnose access denied while reading or writing files. `tail` and `grep` help locate startup errors in captured output. `journalctl` is relevant to systemd-managed services, not this user-started Vite development server.

Do not use `kill` on a PID until its command, parent, and purpose have been checked. To demonstrate a safe permission correction, create a disposable file with `tmp_file=$(mktemp)`, inspect it with `ls -l "$tmp_file"`, change only that file with `chmod 600 "$tmp_file"`, verify the mode, then remove that known temporary file. Do not run recursive permission changes such as `chmod -R` on the project.

## Controlled port-conflict exercise (not run)

After WSL is available, open two WSL terminals. From the repository in Terminal A, occupy the development port with a temporary test server:

```bash
python3 -m http.server 5173 --bind 127.0.0.1
```

In Terminal B, attempt to start the actual tracker with Vite's strict-port option:

```bash
cd /mnt/c/Users/mailt/OneDrive/Desktop/daily_tasks/day5
npm ci
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Vite should report that port 5173 is already in use and exit. That expected error was **not observed here**. Identify the listener and inspect it before acting:

```bash
ss -ltnp 'sport = :5173'
ps -p <PID_FROM_SS> -o pid,ppid,comm,args
```

For the unrelated-service edge case, verify that the listener is the temporary `python3 -m http.server` started in Terminal A—not an old tracker or an unknown system process. Do not kill an unrelated or unidentified process. Safely demonstrate the app on another port instead:

```bash
npm run dev -- --host 127.0.0.1 --port 5174 --strictPort
curl -I http://127.0.0.1:5174/
```

Stop only the temporary test server using Ctrl+C in Terminal A after confirming its identity. Stop the Vite process using Ctrl+C in its own terminal as well. A successful response from `curl` and a listener shown by `ss` would verify the alternate-port resolution; these checks remain unperformed.

## Applying this to the tracker

- If Vite cannot start, inspect port 5173 and the listener's process details; choose another port if its owner is unrelated.
- If reminders appear incorrect, inspect Vite/browser console output and confirm the tracker is running; reminders are calculated in the frontend and there is no reminder worker.
- If project files cannot be read, inspect their owner and mode first. Correct only the specific file or directory after confirming the intended permissions.
- If the app stops unexpectedly, inspect the captured terminal log and available disk space.
- If multiple Vite processes exist, compare their PIDs and full command lines before stopping an instance.

## Verification status and lesson

- Project structure and Vite configuration were inspected; application source was not changed.
- WSL launch was attempted, but blocked with `Wsl/E_ACCESSDENIED`.
- Linux process, disk, port, permission, and log output: **not collected**.
- Port-conflict error, PID identification, safe stop, and successful restart: **not run**.
- No screenshot or successful Linux verification is claimed.

The important troubleshooting habit is to identify and inspect the process before stopping it. For this frontend-only project, the relevant service is Vite, not a backend. The sandbox must allow WSL access before the Linux command table and conflict demonstration can be completed with genuine output.
