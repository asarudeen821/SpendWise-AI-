// Keeps Next.js build output (.next) and the local database (.data) out of OneDrive.
//
// Why: OneDrive locks files while it uploads them. Turbopack creates and deletes
// thousands of files in .next, so Windows refuses the delete and `next dev` crashes
// with "EPERM: operation not permitted, rmdir '.next\dev\build\chunks'".
//
// What it does: only on Windows, and only when this project sits inside a OneDrive
// folder, it replaces .next and .data with directory junctions that point to
// %LOCALAPPDATA%\SpendWise\<project-id>\ (with a node_modules link back to this project,
// so compiled server code still finds its packages). OneDrive does not sync through junctions,
// so those files stay local. Everywhere else it does nothing.
//
// Runs automatically before `npm run dev`, `npm run build` and `npm start`.

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const projectDir = path.resolve(import.meta.dirname, "..");
const FOLDERS = [".next", ".data"];

function insideOneDrive(dir) {
  const roots = [process.env.OneDrive, process.env.OneDriveCommercial, process.env.OneDriveConsumer]
    .filter(Boolean)
    .map((r) => path.resolve(r).toLowerCase());
  const lower = dir.toLowerCase();
  return roots.some((r) => lower === r || lower.startsWith(r + path.sep)) || /[\\/]onedrive( - [^\\/]+)?[\\/]/i.test(dir);
}

function isJunctionTo(linkPath, target) {
  try {
    if (!fs.lstatSync(linkPath).isSymbolicLink()) return false;
    return path.resolve(fs.readlinkSync(linkPath)).toLowerCase() === path.resolve(target).toLowerCase();
  } catch {
    return false;
  }
}

/** Copies a folder's contents (used once, to keep an existing local database). */
function moveContents(from, to) {
  fs.cpSync(from, to, { recursive: true, force: false, errorOnExist: false });
}

function clearReadOnlyRecursive(dir) {
  if (!fs.existsSync(dir)) return;
  try {
    fs.chmodSync(dir, 0o777);
  } catch {
    // ignore
  }
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      try {
        fs.unlinkSync(full);
      } catch {
        // ignore
      }
    } else if (entry.isDirectory()) {
      clearReadOnlyRecursive(full);
    } else {
      try {
        fs.chmodSync(full, 0o666);
      } catch {
        // ignore
      }
    }
  }
}

function removeWithRetry(dir) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      clearReadOnlyRecursive(dir);
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
      return;
    } catch (err) {
      if (attempt === 5) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500 * attempt);
    }
  }
}

/** Clears the ReadOnly attribute on every folder and file under `dir` (not following links). */
function clearReadOnlyAttribute(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (name === "node_modules") continue; // junction back to the project — leave it alone
    const full = path.join(dir, name);
    try {
      if (fs.lstatSync(full).isSymbolicLink()) continue;
    } catch {
      continue;
    }
    spawnSync("attrib", ["-R", full, "/D"], { stdio: "ignore", windowsHide: true });
    spawnSync("attrib", ["-R", path.join(full, "*"), "/S", "/D"], { stdio: "ignore", windowsHide: true });
  }
}

function main() {
  if (process.platform !== "win32" || !insideOneDrive(projectDir)) return;

  const id = crypto.createHash("sha1").update(projectDir.toLowerCase()).digest("hex").slice(0, 10);
  const base = path.join(process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || "C:\\", "AppData", "Local"), "SpendWise", `frontend-${id}`);

  // Compiled server code in .next does `require("react")` etc. Node looks for node_modules
  // next to the file's *real* location (here, under LOCALAPPDATA), so link it back to the project's.
  fs.mkdirSync(base, { recursive: true });
  const modulesLink = path.join(base, "node_modules");
  const modulesTarget = path.join(projectDir, "node_modules");
  if (!isJunctionTo(modulesLink, modulesTarget)) {
    try {
      fs.unlinkSync(modulesLink);
    } catch {
      // not there yet
    }
    fs.symlinkSync(modulesTarget, modulesLink, "junction");
  }

  for (const name of FOLDERS) {
    const link = path.join(projectDir, name);
    const target = path.join(base, name);
    fs.mkdirSync(target, { recursive: true });
    if (isJunctionTo(link, target)) continue;

    let existing = null;
    try {
      existing = fs.lstatSync(link);
    } catch {
      // nothing there yet
    }

    if (existing) {
      if (existing.isSymbolicLink()) {
        fs.unlinkSync(link); // a junction pointing somewhere else
      } else if (existing.isDirectory()) {
        // Build output can simply be rebuilt; the database is worth keeping.
        if (name === ".data") moveContents(link, target);
        removeWithRetry(link);
      } else {
        throw new Error(`${link} exists and is not a folder — remove it and try again.`);
      }
    }

    fs.symlinkSync(target, link, "junction");
    console.log(`[local-cache] ${name} -> ${target} (kept out of OneDrive sync)`);
  }

  // Folders under LOCALAPPDATA can end up with the ReadOnly attribute (e.g. .next\dev\logs).
  // Windows refuses to delete a ReadOnly folder, and `next dev` deletes these on every start,
  // which fails with "EPERM: operation not permitted, rmdir". Clear the attribute first.
  clearReadOnlyAttribute(base);

  // Next.js 16 Turbopack can leave ReadOnly directories inside .next/dev/node_modules
  // (e.g. @electric-sql), causing EPERM on rmdir during `next dev` startup. Clean it proactively.
  const devNodeModules = path.join(base, ".next", "dev", "node_modules");
  if (fs.existsSync(devNodeModules)) {
    try {
      removeWithRetry(devNodeModules);
    } catch {
      // ignore if currently locked by another running dev server
    }
  }
}

try {
  main();
} catch (err) {
  console.error(`[local-cache] Could not move build files out of OneDrive: ${err.message}`);
  console.error("[local-cache] If `next dev` fails with EPERM, pause OneDrive syncing or move the project outside OneDrive.");
  // Don't block the command — Next.js may still work.
}
