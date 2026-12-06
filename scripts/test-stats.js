/**
 * Test unitaire léger pour stats.js (mock Supabase RPC — pas d'appel réseau).
 * Usage : node scripts/test-stats.js
 */
const assert = require("assert");

const rpcCalls = [];

const mockSupabase = {
  rpc: async (fn, args) => {
    rpcCalls.push({ fn, args });
    return { error: null };
  },
};

require.cache[require.resolve("../config")] = {
  exports: { supabase: mockSupabase },
};

const { incrementerStat, setActiveGroups, trackBotMessageSent } = require("../stats");

async function run() {
  rpcCalls.length = 0;

  await incrementerStat("total_commands");
  assert.strictEqual(rpcCalls.length, 1);
  assert.strictEqual(rpcCalls[0].fn, "increment_bot_stat");
  assert.strictEqual(rpcCalls[0].args.stat_column, "total_commands");

  await incrementerStat("invalid_column");
  assert.strictEqual(rpcCalls.length, 1, "colonne invalide ignorée");

  await setActiveGroups(3);
  assert.strictEqual(rpcCalls[1].fn, "set_active_groups");
  assert.strictEqual(rpcCalls[1].args.count, 3);

  trackBotMessageSent();
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(rpcCalls[2].args.stat_column, "total_messages_sent");

  console.log("✅ test-stats.js — OK (mock RPC)");
}

run().catch((err) => {
  console.error("❌ test-stats.js —", err.message);
  process.exit(1);
});
