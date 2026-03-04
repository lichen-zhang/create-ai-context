#!/usr/bin/env node
/* eslint-disable no-console */
const fs = require("fs");
const path = require("path");
const prompts = require("prompts");
const { execSync } = require("child_process");

const CWD = process.cwd();
const TEMPLATE_ROOT = path.join(__dirname, "..", "templates");

function exists(p) {
  try { fs.accessSync(p); return true; } catch { return false; }
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJSON(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJSON(file, obj) {
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + "\n");
}

function writeFileIfAbsent(dst, content) {
  if (exists(dst)) return { written: false };
  ensureDir(path.dirname(dst));
  fs.writeFileSync(dst, content);
  return { written: true };
}

function copyTemplate(src, dst) {
  const content = fs.readFileSync(src, "utf8");
  return writeFileIfAbsent(dst, content);
}

function appendGitignore(lines) {
  const giPath = path.join(CWD, ".gitignore");
  const existing = exists(giPath) ? fs.readFileSync(giPath, "utf8") : "";
  const toAdd = lines.filter((l) => l && !existing.includes(l));
  if (toAdd.length === 0) return { updated: false };

  const sep = existing.endsWith("\n") || existing.length === 0 ? "" : "\n";
  fs.writeFileSync(
    giPath,
    existing + sep + "\n# AI Context Layer (generated)\n" + toAdd.join("\n") + "\n"
  );
  return { updated: true };
}

function addPackageScript(pkg, scriptName, cmd) {
  pkg.scripts = pkg.scripts || {};
  if (!pkg.scripts[scriptName]) {
    pkg.scripts[scriptName] = cmd;
    return true;
  }
  return false;
}

function runCmd(cmd) {
  execSync(cmd, { stdio: "inherit" });
}

function parseArgs(argv) {
  const raw = argv.slice(2);
  const flags = new Set(raw.filter((x) => x.startsWith("-")));
  const positionals = raw.filter((x) => !x.startsWith("-"));

  return {
    cmd: positionals[0] || "init",
    yes: flags.has("--yes") || flags.has("-y"),
    skipGitignore: flags.has("--skip-gitignore"),
    skipRun: flags.has("--skip-run"),
  };
}

function printHelp() {
  console.log(`
create-ai-context

Usage:
  create-ai-context [command] [options]

Commands:
  init      Initialize .ai context layer (default)
  scan      Run ai context generator (npm run ai:context)
  doctor    Diagnose environment and project readiness
  update    (placeholder) Update templates safely (Step 2)

Options:
  -y, --yes            Non-interactive, accept defaults
  --skip-run           Do not run ai:context after init
  --skip-gitignore     Do not append .gitignore rules

Examples:
  create-ai-context --yes
  create-ai-context init --yes
  create-ai-context scan
  create-ai-context doctor
`);
}

function requirePackageJson() {
  const pkgPath = path.join(CWD, "package.json");
  if (!exists(pkgPath)) {
    console.error("❌ No package.json found in current directory.");
    console.error("Please run this command at your project root.");
    process.exit(1);
  }
  return pkgPath;
}

// -------------------- Commands --------------------

async function cmdInit(opts) {
  const pkgPath = requirePackageJson();
  const pkg = readJSON(pkgPath);

  const defaults = {
    projectName: pkg.name || path.basename(CWD),
    writeGitignore: true,
    runAfter: true,
  };

  const answers = opts.yes
    ? defaults
    : await prompts([
        {
          type: "text",
          name: "projectName",
          message: "Project name (for context metadata)",
          initial: defaults.projectName,
        },
        {
          type: "toggle",
          name: "writeGitignore",
          message: "Append .gitignore to ignore generated .ai artifacts?",
          initial: true,
          active: "yes",
          inactive: "no",
        },
        {
          type: "toggle",
          name: "runAfter",
          message: "Run `npm run ai:context` after setup?",
          initial: true,
          active: "yes",
          inactive: "no",
        },
      ]);

  const aiDir = path.join(CWD, ".ai");
  ensureDir(aiDir);

  const written = [];
  const skipped = [];

  // 1) Copy .ai human-maintained files (lowercase)
  const aiTplDir = path.join(TEMPLATE_ROOT, "ai");
  const aiFiles = [
    "agent.md",
    "stack.md",
    "architecture.md",
    "conventions.md",
    "codebase.md",
    "task_workflow.md",
    "readme.md",
  ];

  for (const f of aiFiles) {
    const src = path.join(aiTplDir, f);
    const dst = path.join(aiDir, f);
    const r = copyTemplate(src, dst);
    (r.written ? written : skipped).push(path.relative(CWD, dst));
  }

  // 2) Copy generator script
  const genSrc = path.join(TEMPLATE_ROOT, "scripts", "generate-ai-context.mjs");
  const genDst = path.join(CWD, "scripts", "ai", "generate-ai-context.mjs");
  const genRes = copyTemplate(genSrc, genDst);
  (genRes.written ? written : skipped).push(path.relative(CWD, genDst));

  // 3) Patch package.json scripts
  const changed = addPackageScript(pkg, "ai:context", "node scripts/ai/generate-ai-context.mjs");
  if (changed) {
    writeJSON(pkgPath, pkg);
    written.push("package.json (scripts.ai:context)");
  } else {
    skipped.push("package.json (scripts.ai:context already exists)");
  }

  // 4) Optional: .gitignore
  if (!opts.skipGitignore && answers.writeGitignore) {
    const giAppendPath = path.join(TEMPLATE_ROOT, "gitignore_append.txt");
    const giLines = fs
      .readFileSync(giAppendPath, "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    const giRes = appendGitignore(giLines);
    if (giRes.updated) written.push(".gitignore (appended)");
    else skipped.push(".gitignore (no changes)");
  }

  // summary
  console.log("\n✅ init done.\n");
  if (written.length) {
    console.log("Written/Updated:");
    for (const w of written) console.log("  -", w);
  }
  if (skipped.length) {
    console.log("\nSkipped (already exists):");
    for (const s of skipped) console.log("  -", s);
  }

  const shouldRun = !opts.skipRun && answers.runAfter;
  if (shouldRun) {
    console.log("\n▶ Running: npm run ai:context\n");
    try {
      runCmd("npm run ai:context");
      console.log("\n✅ Generated uppercase .ai artifacts.");
    } catch {
      console.log("\n⚠️ Setup completed, but generation failed.");
      console.log("Try: npm run ai:context");
      process.exitCode = 1;
    }
  } else {
    console.log("\nNext: run `npm run ai:context` to generate uppercase .ai artifacts.");
  }
}

function cmdScan() {
  requirePackageJson();
  console.log("▶ Running: npm run ai:context\n");
  runCmd("npm run ai:context");
}

function cmdDoctor() {
  const checks = [];
  const ok = (msg) => checks.push({ level: "ok", msg });
  const warn = (msg) => checks.push({ level: "warn", msg });
  const err = (msg) => checks.push({ level: "err", msg });

  const pkgPath = path.join(CWD, "package.json");
  if (exists(pkgPath)) ok("package.json found");
  else err("package.json NOT found (run in project root)");

  const aiDir = path.join(CWD, ".ai");
  if (exists(aiDir)) ok(".ai directory exists");
  else warn(".ai directory not found (run init)");

  const genScript = path.join(CWD, "scripts", "ai", "generate-ai-context.mjs");
  if (exists(genScript)) ok("generator script exists: scripts/ai/generate-ai-context.mjs");
  else warn("generator script missing (run init)");

  // node version
  try {
    const nodeV = process.version;
    ok(`node version: ${nodeV}`);
    const major = parseInt(nodeV.replace(/^v/, "").split(".")[0], 10);
    if (major < 18) warn("node < 18 may cause issues (recommend >= 18)");
  } catch {
    warn("cannot detect node version");
  }

  // npm registry (informational)
  try {
    const reg = execSync("npm config get registry", { encoding: "utf8" }).trim();
    ok(`npm registry: ${reg}`);
  } catch {
    warn("cannot read npm registry");
  }

  console.log("\ncreate-ai-context doctor:\n");
  for (const c of checks) {
    const prefix = c.level === "ok" ? "✅" : c.level === "warn" ? "⚠️" : "❌";
    console.log(`${prefix} ${c.msg}`);
  }

  const hasErr = checks.some((c) => c.level === "err");
  if (hasErr) process.exitCode = 1;
}

function cmdUpdate() {
  console.log("update: TODO (Step 2 will implement safe template update).");
  console.log("For now, re-run `init` will NOT overwrite existing files.");
}

// -------------------- main --------------------
(async function main() {
  const opts = parseArgs(process.argv);

  if (opts.cmd === "help" || opts.cmd === "--help" || opts.cmd === "-h") {
    printHelp();
    return;
  }

  switch (opts.cmd) {
    case "init":
      await cmdInit(opts);
      break;
    case "scan":
      cmdScan();
      break;
    case "doctor":
      cmdDoctor();
      break;
    case "update":
      cmdUpdate();
      break;
    default:
      // backward-compat: if user passed unknown positional, treat as init
      console.log(`Unknown command: ${opts.cmd}\n`);
      printHelp();
      process.exitCode = 1;
  }
})();