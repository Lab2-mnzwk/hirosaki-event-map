import test from "node:test";
import assert from "node:assert/strict";
import { jsonDataStore } from "@/lib/data/json-store";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("巡回ロック：同時に呼ばれても実行は1本だけ", async () => {
  const results = await Promise.all(
    [1, 2, 3].map((i) => jsonDataStore.withJobLock("test-concurrent", 5_000, async () => { await sleep(50); return i; }))
  );
  assert.deepEqual(results.filter((r) => r.acquired).length, 1);
  assert.deepEqual(results.filter((r) => !r.acquired).length, 2);
});

test("巡回ロック：完了後・例外後は解放され、期限切れは取り直せる", async () => {
  assert.deepEqual(await jsonDataStore.withJobLock("test-release", 5_000, async () => "a"), { acquired: true, value: "a" });
  assert.deepEqual(await jsonDataStore.withJobLock("test-release", 5_000, async () => "b"), { acquired: true, value: "b" });
  await assert.rejects(jsonDataStore.withJobLock("test-release", 5_000, async () => { throw new Error("x"); }));
  assert.deepEqual(await jsonDataStore.withJobLock("test-release", 5_000, async () => "c"), { acquired: true, value: "c" });

  // 期限1ms のロックを持ったまま待つ間に、別の呼び出しが期限切れとして取り直せる
  let inner: unknown;
  await jsonDataStore.withJobLock("test-expire", 1, async () => {
    await sleep(10);
    inner = await jsonDataStore.withJobLock("test-expire", 5_000, async () => "taken-over");
  });
  assert.deepEqual(inner, { acquired: true, value: "taken-over" });
});
