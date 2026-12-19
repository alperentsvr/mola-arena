// node --test   (sunucuyu kısa sürelerle başlatıp iki istemciyle oynar)
process.env.QUESTION_MS = "600";
process.env.REVEAL_MS = "100";
process.env.QUESTIONS_PER_GAME = "3";
process.env.BOT_WAIT_MS = "800";
process.env.DATA_FILE = require("path").join(require("os").tmpdir(), "mola-test-" + process.pid + ".json");

const test = require("node:test");
const assert = require("node:assert");
const WebSocket = require("ws");
const { server } = require("../server");

let url;
test.before(() => new Promise((r) => server.listen(0, () => { url = `ws://127.0.0.1:${server.address().port}/ws`; r(); })));
test.after(() => new Promise((r) => server.close(r)));

function client(name, ilce, strategy) {
  const ws = new WebSocket(url);
  const log = [];
  const done = new Promise((resolve) => {
    ws.on("message", (raw) => {
      const m = JSON.parse(raw);
      log.push(m);
      if (m.t === "welcome") ws.send(JSON.stringify({ t: "queue" }));
      if (m.t === "question" && strategy) {
        const choice = strategy(m);
        if (choice !== null) ws.send(JSON.stringify({ t: "answer", index: m.index, choice }));
      }
      if (m.t === "end") resolve(m);
    });
  });
  ws.on("open", () => ws.send(JSON.stringify({ t: "hello", name, ilce })));
  return { ws, log, done };
}

test("iki oyuncu eşleşir ve oyunu bitirir", async () => {
  const a = client("Ayşe", "Nilüfer", () => 0);
  const b = client("Mehmet", "Gemlik", () => null); // hiç cevap vermez
  const [ea, eb] = await Promise.all([a.done, b.done]);
  const ma = a.log.find((m) => m.t === "match");
  assert.strictEqual(ma.opponent.name, "Mehmet");
  assert.strictEqual(ma.opponent.bot, false);
  assert.strictEqual(a.log.filter((m) => m.t === "question").length, 3);
  assert.strictEqual(eb.you, 0);
  assert.ok(ea.you >= 0);
  assert.ok(["win", "draw"].includes(ea.result));
  assert.strictEqual(eb.result, ea.result === "win" ? "lose" : "draw");
  a.ws.close(); b.ws.close();
});

test("doğru cevap puan getirir, yanlış getirmez", async () => {
  const a = client("Doğru", "Osmangazi", () => 2);
  const b = client("Rakip", "Yıldırım", () => null);
  await Promise.all([a.done, b.done]);
  const reveals = a.log.filter((m) => m.t === "reveal");
  assert.strictEqual(reveals.length, 3);
  for (const r of reveals) {
    if (r.correct === 2) assert.ok(r.you.points >= 100 && r.you.points <= 150, JSON.stringify(r));
    else assert.strictEqual(r.you.points, 0);
    assert.strictEqual(r.opp.choice, null);
  }
  a.ws.close(); b.ws.close();
});

test("rakip yoksa bot ile eşleşir", async () => {
  const a = client("Yalnız", "Kadıköy", () => 1);
  await a.done;
  const m = a.log.find((x) => x.t === "match");
  assert.strictEqual(m.opponent.bot, true);
  a.ws.close();
});

test("rakip ayrılırsa kalan kazanır", async () => {
  const a = client("Kalan", "Çankaya", () => null);
  const b = client("Giden", "Keçiören", () => null);
  b.ws.on("message", (raw) => { if (JSON.parse(raw).t === "question") b.ws.close(); });
  const ea = await a.done;
  assert.strictEqual(ea.result, "win");
  assert.strictEqual(ea.reason, "rakip ayrıldı");
  a.ws.close();
});

test("sıralama ilçe bazında tutulur", async () => {
  const ws = new WebSocket(url);
  const lb = await new Promise((r) => {
    ws.on("open", () => ws.send(JSON.stringify({ t: "leaderboard" })));
    ws.on("message", (raw) => r(JSON.parse(raw)));
  });
  const names = lb.ilceler.map((x) => x.ilce);
  assert.ok(names.includes("Nilüfer") && names.includes("Gemlik"));
  assert.ok(!names.includes("Bot"));
  ws.close();
});
