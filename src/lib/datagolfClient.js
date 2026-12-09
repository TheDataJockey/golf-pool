// Shared DataGolf request helper. Edge functions pass in fetch, sleep, and
// the Supabase client. The API key is added to the query string here and
// stripped from every error string.

import { contentHash, countRows, maxSourceUpdated, redactSecrets } from "./golfHistory.js";

const BASE = "https://feeds.datagolf.com";

function sleep(ms, sleepImpl) {
  return sleepImpl(ms);
}

async function takeSlot(supabase, endpoint, sleepImpl) {
  const deadline = Date.now() + 20000;
  for (;;) {
    const { data, error } = await supabase.rpc("datagolf_reserve", { p_endpoint: endpoint });
    if (error) throw new Error(redactSecrets(error.message || "reserve failed"));
    if (!data) return;
    const wake = Date.parse(data);
    if (!Number.isFinite(wake) || wake - Date.now() > 25000 || Date.now() > deadline) {
      const budget = new Error("datagolf budget");
      budget.code = "budget";
      throw budget;
    }
    await sleep(Math.max(0, wake - Date.now()) + 50, sleepImpl);
  }
}

export async function runDatagolfGet({ supabase, path, params = {}, key, fetchImpl, sleepImpl, eventId = null, year = null }) {
  if (!key) return { ok: false, status: 0, body: null, error: "DATAGOLF_API_KEY is not set", changed: false, rowCount: 0 };
  if (!path || !path.startsWith("/") || path.startsWith("//") || path.includes("://")) {
    return { ok: false, status: 0, body: null, error: "bad datagolf path", changed: false, rowCount: 0 };
  }

  const url = new URL(BASE + path);
  for (const [name, value] of Object.entries(params)) {
    if (value == null || value === "" || name.toLowerCase() === "key") continue;
    url.searchParams.set(name, String(value));
  }
  url.searchParams.set("file_format", "json");
  url.searchParams.set("key", key);

  let last = { ok: false, status: 0, body: null, error: "no response", changed: false, rowCount: 0, contentHash: null };
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await takeSlot(supabase, path, sleepImpl);
    } catch (error) {
      if (error.code === "budget") {
        return { ok: false, status: 429, body: null, error: "rate limited", changed: false, rowCount: 0 };
      }
      return { ok: false, status: 0, body: null, error: redactSecrets(error.message, key), changed: false, rowCount: 0 };
    }

    let response;
    let raw = "";
    try {
      response = await fetchImpl(url);
      raw = await response.text();
    } catch (error) {
      last = { ok: false, status: 0, body: null, error: redactSecrets(error.message, key), changed: false, rowCount: 0, contentHash: null };
      if (attempt < 3) {
        await sleep(1000 * (2 ** attempt), sleepImpl);
        continue;
      }
      return last;
    }

    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
    const status = response.status;
    const rowCount = countRows(body);
    const hash = raw ? await contentHash(raw) : null;
    const changed = await recordPoll(supabase, {
      endpoint: path,
      eventId,
      year,
      status,
      rowCount,
      contentHash: status >= 200 && status < 300 ? hash : null,
      sourceUpdated: maxSourceUpdated(body),
      key,
    });
    last = {
      ok: status >= 200 && status < 300 && body != null,
      status,
      body,
      error: status >= 200 && status < 300 ? null : `datagolf ${status}`,
      changed,
      rowCount,
      contentHash: hash,
    };
    if (status === 429) return { ...last, error: "rate limited" };
    if (status >= 500 && attempt < 3) {
      await sleep(1000 * (2 ** attempt), sleepImpl);
      continue;
    }
    return last;
  }
  return last;
}

async function recordPoll(supabase, row) {
  const { data, error } = await supabase.rpc("datagolf_record_poll", {
    p_endpoint: row.endpoint,
    p_event_id: row.eventId,
    p_year: row.year,
    p_status: row.status,
    p_row_count: row.rowCount,
    p_content_hash: row.contentHash,
    p_source_updated: row.sourceUpdated,
  });
  if (error) throw new Error(redactSecrets(error.message, row.key));
  return data === true;
}
