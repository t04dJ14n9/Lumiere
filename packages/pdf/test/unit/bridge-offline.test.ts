import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { open, readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { toolInputs } from "../../src/shared/bridge-tool-inputs";

test("the shim initializes, lists tools and explains every call without a matching window", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "offline-bridge-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const calls = Object.keys(toolInputs).map((name) => ({
    method: "tools/call",
    params: { name, arguments: {} },
  }));
  const requests = [
    {
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "test", version: "1" },
      },
    },
    { method: "tools/list" },
    ...calls,
  ].map((request, id) => ({ jsonrpc: "2.0", id, ...request }));
  const file = path.join(dir, "requests");
  await writeFile(
    file,
    requests.map((request) => JSON.stringify(request)).join("\n") + "\n",
  );
  const input = await open(file);
  t.after(() => input.close());
  const outputFile = path.join(dir, "responses");
  const output = await open(outputFile, "w");
  t.after(() => output.close());
  const child = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      path.resolve(import.meta.dirname, "../../src/bridge-stdio/main.ts"),
    ],
    {
      stdio: [input.fd, output.fd, "pipe"],
      encoding: "utf8",
      env: {
        ...process.env,
        AGENT_PDF_BRIDGE_DIR: dir,
        AGENT_PDF_BRIDGE_PID: "",
      },
    },
  );
  assert.equal(child.status, 0, child.stderr);
  const answers = (await readFile(outputFile, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .sort((a, b) => a.id - b.id);
  assert.equal(answers[0].result?.protocolVersion, "2025-03-26");
  assert.deepEqual(
    answers[1].result.tools.map((tool: { name: string }) => tool.name).sort(),
    Object.keys(toolInputs).sort(),
  );
  assert.equal(answers.length, requests.length);
  for (const answer of answers.slice(2)) {
    assert.equal(answer.result.isError, true);
    assert.match(
      answer.result.content[0].text,
      /No Lumiere window .*Open the folder in VS Code with Lumiere in a trusted workspace/u,
    );
  }
});
