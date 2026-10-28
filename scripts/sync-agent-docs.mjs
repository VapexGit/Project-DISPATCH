import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [claudeDoc, agentsDoc] = ["CLAUDE.md", "AGENTS.md"].map((name) => join(root, name));
const checkOnly = process.argv.includes("--check");

function fail(message) {
  console.error(message);
  process.exit(1);
}

function copy(source, target) {
  writeFileSync(target, readFileSync(source));
  console.log(`agent-docs: synced ${basename(source)} -> ${basename(target)}`);
}

function newest(first, second) {
  return statSync(second).mtimeMs > statSync(first).mtimeMs ? second : first;
}

const claudeExists = existsSync(claudeDoc);
const agentsExists = existsSync(agentsDoc);

if (!claudeExists && !agentsExists) fail("agent-docs: neither CLAUDE.md nor AGENTS.md exists");

if (claudeExists !== agentsExists) {
  if (checkOnly) fail("agent-docs: CLAUDE.md and AGENTS.md must both exist. Run npm run docs:sync");
  const source = claudeExists ? claudeDoc : agentsDoc;
  copy(source, source === claudeDoc ? agentsDoc : claudeDoc);
  process.exit(0);
}

if (readFileSync(claudeDoc).equals(readFileSync(agentsDoc))) process.exit(0);

if (checkOnly) fail("agent-docs: CLAUDE.md and AGENTS.md differ. Run npm run docs:sync");

const source = newest(claudeDoc, agentsDoc);
copy(source, source === claudeDoc ? agentsDoc : claudeDoc);
