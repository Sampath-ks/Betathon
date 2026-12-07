#!/usr/bin/env node
/**
 * One command to run BodyVerse on a USB-connected Android phone:
 *   npm run dev            (from the repo root)
 *
 * 1. Forwards the dev-server and AI-server ports over USB (adb reverse), so no Wi-Fi is needed.
 * 2. Starts the AI server in watch mode (restarts itself when server code changes).
 * 3. Starts Expo and opens the app on the phone (reloads itself when app code changes).
 * Ctrl+C stops everything.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const server = path.join(root, "server");
const mobile = path.join(root, "mobile");
const isWin = process.platform === "win32";

function log(msg) {
  console.log(`\x1b[35m[dev]\x1b[0m ${msg}`);
}

function ensureInstalled(dir) {
  if (existsSync(path.join(dir, "node_modules"))) return;
  log(`installing packages in ${path.basename(dir)}/ ...`);
  const r = spawnSync("npm install", { cwd: dir, stdio: "inherit", shell: true });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

/** Stop leftovers from a previous run that still hold our ports. */
function freePorts(ports) {
  for (const port of ports) {
    if (isWin) {
      const r = spawnSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8" });
      const pids = new Set(
        (r.stdout ?? "")
          .split("\n")
          .filter((l) => l.includes("LISTENING") && new RegExp(`:${port}\\s`).test(l))
          .map((l) => l.trim().split(/\s+/).pop())
          .filter((pid) => pid && pid !== "0"),
      );
      for (const pid of pids) spawnSync("taskkill", ["/PID", pid, "/T", "/F"], { stdio: "ignore" });
      if (pids.size) log(`stopped old process on port ${port}`);
    } else {
      const r = spawnSync("lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" });
      for (const pid of (r.stdout ?? "").split("\n").filter(Boolean)) {
        try { process.kill(Number(pid)); log(`stopped old process on port ${port}`); } catch {}
      }
    }
  }
}

function adbReverse() {
  const devices = spawnSync("adb", ["devices"], { encoding: "utf8" });
  if (devices.error || devices.status !== 0) {
    log("adb not found: skipping USB setup (use the same Wi-Fi instead).");
    return false;
  }
  const lines = devices.stdout.split("\n").slice(1).filter((l) => l.trim());
  if (lines.some((l) => l.includes("unauthorized"))) {
    log("phone is connected but not authorised: tap 'Allow' on the USB debugging prompt, then rerun.");
    return false;
  }
  if (!lines.some((l) => /\tdevice\b/.test(l))) {
    log("no phone connected over USB.");
    return false;
  }
  for (const port of ["8081", "8787"]) {
    spawnSync("adb", ["reverse", `tcp:${port}`, `tcp:${port}`], { stdio: "ignore" });
  }
  log("USB ports forwarded (8081 app, 8787 AI server).");
  return true;
}

function run(name, color, command, cwd) {
  // One command string (not cmd + args) so Windows shells don't warn about unescaped args.
  const child = spawn(command, { cwd, shell: true, env: { ...process.env, FORCE_COLOR: "1" } });
  const tag = `\x1b[${color}m[${name}]\x1b[0m `;
  const pipe = (stream, out) => {
    let buf = "";
    stream.on("data", (d) => {
      buf += d.toString();
      const parts = buf.split(/\r?\n/);
      buf = parts.pop() ?? "";
      for (const line of parts) if (line.trim()) out.write(tag + line + "\n");
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on("exit", (code) => log(`${name} exited (${code ?? "signal"})`));
  return child;
}

ensureInstalled(server);
ensureInstalled(mobile);
freePorts(["8081", "8787"]);
const usb = adbReverse();

const children = [
  run("server", "36", "node --watch --env-file-if-exists=.env src/index.ts", server),
  run("app", "32", `npx expo start${usb ? " --android --localhost" : ""}`, mobile),
];

function shutdown() {
  for (const c of children) {
    if (c.exitCode !== null) continue;
    // On Windows, kill() only stops the shell; taskkill /T takes its children with it.
    if (isWin) spawnSync("taskkill", ["/PID", String(c.pid), "/T", "/F"], { stdio: "ignore" });
    else c.kill();
  }
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
