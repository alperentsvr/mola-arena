// Mola Arena sunucusu: eşleşme kuyruğu + gerçek zamanlı bilgi düellosu (WebSocket).
// Çalıştırma: node server.js   (PORT ortam değişkeni, yoksa 8080)
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");
const ALL_QUESTIONS = require("./questions");

const CFG = {
  port: Number(process.env.PORT || 8080),
  questionsPerGame: Number(process.env.QUESTIONS_PER_GAME || 7),
  questionMs: Number(process.env.QUESTION_MS || 12000),
  revealMs: Number(process.env.REVEAL_MS || 2500),
  botWaitMs: Number(process.env.BOT_WAIT_MS || 20000), // 0 = bot kapalı
  dataFile: process.env.DATA_FILE || path.join(__dirname, "data.json"),
};

// ---------- kalıcı sıralama (dosyada; Render ücretsiz planda yeniden başlatınca sıfırlanır) ----------
let stats = { players: {}, ilceler: {} };
try { stats = JSON.parse(fs.readFileSync(CFG.dataFile, "utf8")); } catch (_) {}
let dirty = false;
setInterval(() => { if (dirty) { dirty = false; fs.writeFile(CFG.dataFile, JSON.stringify(stats), () => {}); } }, 5000).unref();

function recordResult(player, points, won) {
  if (player.bot) return;
  const p = stats.players[player.id] || (stats.players[player.id] = { name: player.name, ilce: player.ilce, puan: 0, oyun: 0, galibiyet: 0 });
  p.name = player.name; p.ilce = player.ilce;
  p.puan += points; p.oyun += 1; if (won) p.galibiyet += 1;
  const key = player.ilce || "Bilinmiyor";
  const i = stats.ilceler[key] || (stats.ilceler[key] = { puan: 0, oyun: 0, galibiyet: 0 });
  i.puan += points; i.oyun += 1; if (won) i.galibiyet += 1;
  dirty = true;
}

function leaderboard() {
  const ilceler = Object.entries(stats.ilceler).map(([ilce, v]) => ({ ilce, ...v }))
    .sort((a, b) => b.puan - a.puan).slice(0, 10);
  const oyuncular = Object.values(stats.players).map(({ name, ilce, puan, galibiyet, oyun }) => ({ name, ilce, puan, galibiyet, oyun }))
    .sort((a, b) => b.puan - a.puan).slice(0, 10);
  return { ilceler, oyuncular };
}

// ---------- yardımcılar ----------
const send = (p, msg) => { if (!p.bot && p.ws.readyState === 1) p.ws.send(JSON.stringify(msg)); };
const clean = (s, max) => String(s || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max);
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function pickQuestions(n) {
  return shuffle(ALL_QUESTIONS).slice(0, n).map((x) => {
    const order = shuffle([0, 1, 2, 3].slice(0, x.c.length));
    return { text: x.q, choices: order.map((i) => x.c[i]), correct: order.indexOf(x.a) };
  });
}

// ---------- eşleşme ----------
const queue = []; // bekleyen oyuncular (tek mod: "bilgi")

function enqueue(p) {
  if (p.room || queue.includes(p)) return;
  queue.push(p);
  p.queuedAt = Date.now();
  send(p, { t: "queued", mode: "bilgi", waiting: queue.length });
  tryMatch();
  if (CFG.botWaitMs > 0 && queue.includes(p)) {
    p.botTimer = setTimeout(() => {
      if (queue.includes(p)) { dequeue(p); startRoom(p, makeBot()); }
    }, CFG.botWaitMs);
  }
}
function dequeue(p) {
  const i = queue.indexOf(p);
  if (i >= 0) queue.splice(i, 1);
  clearTimeout(p.botTimer);
}
function tryMatch() {
  while (queue.length >= 2) {
    const a = queue.shift(), b = queue.shift();
    clearTimeout(a.botTimer); clearTimeout(b.botTimer);
    startRoom(a, b);
  }
}
const BOT_NAMES = ["Şarj Ustası", "Yolcu Bot", "Menzil Avcısı", "Gemlik Bot"];
function makeBot() {
  return { id: "bot-" + crypto.randomUUID(), name: BOT_NAMES[crypto.randomInt(BOT_NAMES.length)], ilce: "Bot", bot: true };
}

// ---------- oda / oyun ----------
let roomSeq = 0;
function startRoom(a, b) {
  const room = { id: "oda-" + (++roomSeq), players: [a, b], qs: pickQuestions(CFG.questionsPerGame), idx: -1, score: new Map(), answers: new Map(), over: false };
  for (const p of room.players) { p.room = room; room.score.set(p, 0); }
  for (const p of room.players) {
    const o = other(room, p);
    send(p, { t: "match", room: room.id, total: room.qs.length, opponent: { name: o.name, ilce: o.ilce, bot: !!o.bot } });
  }
  room.timer = setTimeout(() => nextQuestion(room), 1500);
}
const other = (room, p) => room.players[0] === p ? room.players[1] : room.players[0];

function nextQuestion(room) {
  if (room.over) return;
  room.idx++;
  if (room.idx >= room.qs.length) return finish(room, "bitti");
  const q = room.qs[room.idx];
  room.answers = new Map();
  room.askedAt = Date.now();
  for (const p of room.players) send(p, { t: "question", index: room.idx, total: room.qs.length, text: q.text, choices: q.choices, ms: CFG.questionMs });
  for (const p of room.players) if (p.bot) botAnswer(room, p);
  room.timer = setTimeout(() => reveal(room), CFG.questionMs);
}

function botAnswer(room, bot) {
  const idx = room.idx, q = room.qs[idx];
  const delay = 2000 + crypto.randomInt(Math.max(1, CFG.questionMs - 4000));
  setTimeout(() => {
    if (room.over || room.idx !== idx) return;
    const right = crypto.randomInt(100) < 65;
    const choice = right ? q.correct : (q.correct + 1 + crypto.randomInt(q.choices.length - 1)) % q.choices.length;
    answer(room, bot, idx, choice);
  }, delay);
}

function answer(room, p, index, choice) {
  if (room.over || index !== room.idx || room.answers.has(p)) return;
  if (!Number.isInteger(choice) || choice < 0 || choice >= room.qs[room.idx].choices.length) return;
  const elapsed = Date.now() - room.askedAt;
  room.answers.set(p, { choice, elapsed });
  send(other(room, p), { t: "opponent_answered", index });
  if (room.answers.size === room.players.length) { clearTimeout(room.timer); reveal(room); }
}

function reveal(room) {
  if (room.over) return;
  const q = room.qs[room.idx];
  const gained = new Map();
  for (const p of room.players) {
    const a = room.answers.get(p);
    let pts = 0;
    if (a && a.choice === q.correct) {
      const left = Math.max(0, CFG.questionMs - a.elapsed);
      pts = 100 + Math.round(50 * left / CFG.questionMs); // doğru + hız bonusu
    }
    gained.set(p, pts);
    room.score.set(p, room.score.get(p) + pts);
  }
  for (const p of room.players) {
    const o = other(room, p), mine = room.answers.get(p), theirs = room.answers.get(o);
    send(p, {
      t: "reveal", index: room.idx, correct: q.correct,
      you: { choice: mine ? mine.choice : null, points: gained.get(p), total: room.score.get(p) },
      opp: { choice: theirs ? theirs.choice : null, points: gained.get(o), total: room.score.get(o) },
    });
  }
  room.timer = setTimeout(() => nextQuestion(room), CFG.revealMs);
}

function finish(room, reason, leaver) {
  if (room.over) return;
  room.over = true;
  clearTimeout(room.timer);
  for (const p of room.players) {
    const o = other(room, p);
    let result;
    if (leaver) result = p === leaver ? "lose" : "win";
    else result = room.score.get(p) > room.score.get(o) ? "win" : room.score.get(p) < room.score.get(o) ? "lose" : "draw";
    recordResult(p, room.score.get(p), result === "win");
    p.room = null;
    send(p, { t: "end", result, reason, you: room.score.get(p), opp: room.score.get(o) });
  }
}

// ---------- HTTP + WebSocket ----------
const server = http.createServer((req, res) => {
  if (req.url === "/health") { res.writeHead(200, { "content-type": "text/plain" }); return res.end("ok"); }
  if (req.url === "/leaderboard") { res.writeHead(200, { "content-type": "application/json; charset=utf-8" }); return res.end(JSON.stringify(leaderboard())); }
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
  res.end("Mola Arena sunucusu çalışıyor. WebSocket: /ws\n");
});

const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 4096 });
wss.on("connection", (ws) => {
  const p = { id: crypto.randomUUID(), name: "Sürücü", ilce: "", ws, room: null };
  ws.on("pong", () => { ws._molaDead = false; });
  ws.on("message", (raw) => {
    let m; try { m = JSON.parse(raw); } catch (_) { return; }
    switch (m && m.t) {
      case "hello":
        if (typeof m.playerId === "string" && /^[0-9a-f-]{36}$/.test(m.playerId)) p.id = m.playerId;
        p.name = clean(m.name, 20) || "Sürücü";
        p.ilce = clean(m.ilce, 30);
        send(p, { t: "welcome", playerId: p.id, me: stats.players[p.id] || null });
        break;
      case "queue": enqueue(p); break;
      case "cancel": dequeue(p); send(p, { t: "cancelled" }); break;
      case "answer": if (p.room) answer(p.room, p, m.index, m.choice); break;
      case "leave": if (p.room) finish(p.room, "rakip ayrıldı", p); break;
      case "leaderboard": send(p, { t: "leaderboard", ...leaderboard() }); break;
    }
  });
  ws.on("close", () => {
    dequeue(p);
    if (p.room) finish(p.room, "rakip ayrıldı", p);
  });
});

// Kapsama alanından çıkan araçların bağlantısını temizle
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws._molaDead) { ws.terminate(); continue; }
    ws._molaDead = true;
    ws.ping();
  }
}, 30000).unref();

if (require.main === module) {
  server.listen(CFG.port, () => console.log(`Mola Arena sunucusu :${CFG.port} üzerinde`));
}
module.exports = { server, CFG, leaderboard };
