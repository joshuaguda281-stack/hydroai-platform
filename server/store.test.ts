import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("durable store restores records and hashed sessions after a restart", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "hydroai-store-test-"));
  const previousPath = process.env.HYDROAI_DATA_FILE;
  process.env.HYDROAI_DATA_FILE = path.join(directory, "store.json");
  try {
    const { InMemoryStore } = await import("./store.js");
    const first = new InMemoryStore();
    const user = first.users[0];
    const token = first.createSession(user.id);
    first.flush();

    const second = new InMemoryStore();
    assert.equal(second.users.length, first.users.length);
    assert.equal(second.getUserByToken(token)?.id, user.id);
    const disk = fs.readFileSync(process.env.HYDROAI_DATA_FILE, "utf8");
    assert.equal(disk.includes(token), false);
    assert.equal(fs.statSync(process.env.HYDROAI_DATA_FILE).mode & 0o777, 0o600);
  } finally {
    if (previousPath === undefined) delete process.env.HYDROAI_DATA_FILE;
    else process.env.HYDROAI_DATA_FILE = previousPath;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
