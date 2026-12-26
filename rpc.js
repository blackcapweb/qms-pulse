// Live status of the public QMS Testnet 2 RPC endpoint, measured from the visitor's browser.
// Self-contained on purpose: if the explorer API is down, this panel still works, and vice versa.
(() => {
  const RPC = "https://rpc.testnet.qms.finance";
  const CHAIN_ID = 19480;
  const CHECK_MS = 30_000;
  const TIMEOUT_MS = 10_000;
  const STALE_AFTER = 120; // seconds without a new block; blocks target 10 s
  const KEEP = 20;         // response times kept for the median

  const $ = (id) => document.getElementById(id);
  const int = (n) => n.toLocaleString("en-US");
  const times = [];
  let checking = false;
  let lastCheck = 0;

  async function post(body) {
    const res = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 429) throw new Error("rate limited, try again shortly");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  const call = (id, method, params = []) => ({ jsonrpc: "2.0", id, method, params });

  async function readChain() {
    const answers = await post([
      call(1, "eth_chainId"),
      call(2, "eth_getBlockByNumber", ["latest", false]),
      call(3, "eth_getBlockByNumber", ["finalized", false]),
    ]);
    if (!Array.isArray(answers)) throw new Error(answers.error?.message || "unexpected answer");
    const result = (id) => {
      const a = answers.find((x) => x.id === id);
      if (!a || a.error || a.result == null) throw new Error(a?.error?.message || "empty answer");
      return a.result;
    };
    const block = (b) => ({ height: Number(b.number), time: Number(b.timestamp) });
    return { chainId: Number(result(1)), latest: block(result(2)), finalized: block(result(3)) };
  }

  // Timed after readChain(), so connection setup is not counted.
  async function timeOneCall() {
    const start = performance.now();
    const a = await post(call(4, "eth_blockNumber"));
    if (a.error) throw new Error(a.error.message);
    return performance.now() - start;
  }

  function median(list) {
    const s = [...list].sort((a, b) => a - b);
    const mid = s.length >> 1;
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  function setState(kind, text) {
    $("rpc-state").className = "pill " + kind;
    $("rpc-state").textContent = text;
  }

  function setTile(id, value, note) {
    $(id).querySelector(".value").textContent = value;
    $(id).querySelector(".note").textContent = note;
  }

  async function check() {
    if (checking) return;
    checking = true;
    lastCheck = Date.now();
    try {
      const { chainId, latest, finalized } = await readChain();
      const ms = await timeOneCall();
      times.push(ms);
      if (times.length > KEEP) times.shift();

      const age = Math.max(0, Math.round(Date.now() / 1000 - latest.time));
      const behind = Math.max(0, latest.height - finalized.height);
      setTile("rpc-time", `${Math.round(ms)} ms`, `median ${Math.round(median(times))} ms · ${times.length} check${times.length === 1 ? "" : "s"}`);
      setTile("rpc-latest", "#" + int(latest.height), `${int(age)} s old at check`);
      setTile("rpc-final", "#" + int(finalized.height), `${int(behind)} block${behind === 1 ? "" : "s"} behind latest`);

      if (chainId !== CHAIN_ID) setState("bad", `Unexpected chain ID ${chainId}`);
      else if (age > STALE_AFTER) setState("warn", `Responding, but no new block for ${int(age)} s`);
      else setState("ok", "Operational");
      $("rpc-checked").textContent = "Checked " + new Date().toLocaleTimeString();
    } catch (e) {
      console.error(e);
      const why = e.name === "TimeoutError" ? `no answer in ${TIMEOUT_MS / 1000} s`
        : e instanceof TypeError ? "could not connect" : e.message;
      setState("bad", "Check failed: " + why);
      // Older values stay visible, with the time of the failed check next to them.
      $("rpc-checked").textContent = "Failed " + new Date().toLocaleTimeString() + (times.length ? " · values are from the last good check" : "");
    } finally {
      checking = false;
    }
  }

  $("refresh").addEventListener("click", check);
  setInterval(() => { if (!document.hidden) check(); }, CHECK_MS);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastCheck >= CHECK_MS) check();
  });
  check();
})();
