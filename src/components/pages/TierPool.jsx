// One scrolling page for a majors or signature tier pool.
// Tap a golfer to put them on your card. No entry fees.
import { useEffect, useState } from "react";
import { BORDER, BILLS_RED, BILLS_WHITE } from "../../lib/constants.js";
import {
  formatTierDeadline,
  TIER_LAYOUT_LOCKED,
  cardOwnerLabel,
  formatTierScore,
  formatWinPct,
  groupTiers,
  nextPickChange,
  normalizeTierRules,
  rulesSummary,
  tierEventOpen,
  tierEventStarted,
  tierSetLabel,
  validateTierRules,
} from "../../lib/tierPool.js";
import { publicErrorMessage } from "../../lib/publicCopy.js";

const card = {
  background: "rgba(0,51,141,0.08)",
  border: `1px solid ${BORDER}`,
  borderRadius: 16,
  padding: 16,
};
const quiet = { fontSize: 13, color: "#94a3b8", lineHeight: 1.5 };
const button = {
  background: "rgba(255,255,255,0.06)",
  border: `1px solid ${BORDER}`,
  borderRadius: 8,
  color: "#cbd5e1",
  fontSize: 12,
  padding: "6px 10px",
  cursor: "pointer",
  fontFamily: "'DM Sans', sans-serif",
};

export default function TierPool({ supabase, pool, me, members, canManage, platformAdmin, m = false }) {
  const [rules, setRules] = useState(() => normalizeTierRules(pool?.settings));
  const [draft, setDraft] = useState(() => normalizeTierRules(pool?.settings));
  const [events, setEvents] = useState([]);
  const [field, setField] = useState([]);
  const [picks, setPicks] = useState([]);
  const [standings, setStandings] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [notes, setNotes] = useState({});
  const [editingId, setEditingId] = useState(me?.id || "");
  const [rebuild, setRebuild] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancel = false;
    async function load() {
      if (!pool?.id) return;
      setLoading(true);
      const [poolRow, eventRes, fieldRes, pickRes, standingRes, catalogRes] = await Promise.all([
        supabase.from("pools").select("settings").eq("id", pool.id).single(),
        supabase.from("tier_pool_events").select("*").eq("pool_id", pool.id).order("start_date").order("name"),
        supabase.from("tier_field_tiers").select("*").eq("pool_id", pool.id),
        supabase.from("tier_picks").select("*").eq("pool_id", pool.id),
        supabase.rpc("tier_standings", { p_pool: pool.id }),
        supabase.from("season_event_sets").select("*").eq("season", pool.season).eq("set_key", normalizeTierRules(pool.settings).event_set).order("sort_order"),
      ]);
      if (cancel) return;
      const nextRules = normalizeTierRules(poolRow.data?.settings || pool.settings);
      const nextEvents = eventRes.data || [];
      let nextField = fieldRes.data || [];
      const have = new Set(nextField.map(row => String(row.pool_event_id)));
      const buildNotes = {};
      for (const event of nextEvents) {
        if (!event.counts || have.has(String(event.id))) continue;
        const built = await supabase.rpc("build_tier_field", { p_pool: pool.id, p_event: event.id });
        if (built.error) buildNotes[event.id] = publicErrorMessage(built.error.message);
      }
      if (Object.keys(buildNotes).length || nextEvents.some(event => !have.has(String(event.id)))) {
        const again = await supabase.from("tier_field_tiers").select("*").eq("pool_id", pool.id);
        nextField = again.data || nextField;
      }
      if (cancel) return;
      setRules(nextRules);
      setDraft(nextRules);
      setEvents(nextEvents);
      setField(nextField);
      setPicks(pickRes.data || []);
      setStandings(standingRes.data || []);
      setCatalog(catalogRes.data || []);
      setNotes(buildNotes);
      setError(publicErrorMessage(poolRow.error?.message || eventRes.error?.message || standingRes.error?.message || "", ""));
      setLoading(false);
    }
    load();
    return () => { cancel = true; };
  }, [pool?.id, pool?.settings, pool?.season, supabase]);

  useEffect(() => {
    if (me?.id) setEditingId(me.id);
  }, [me?.id, pool?.id]);

  async function reload() {
    const [eventRes, fieldRes, pickRes, standingRes, catalogRes] = await Promise.all([
      supabase.from("tier_pool_events").select("*").eq("pool_id", pool.id).order("start_date").order("name"),
      supabase.from("tier_field_tiers").select("*").eq("pool_id", pool.id),
      supabase.from("tier_picks").select("*").eq("pool_id", pool.id),
      supabase.rpc("tier_standings", { p_pool: pool.id }),
      supabase.from("season_event_sets").select("*").eq("season", pool.season).eq("set_key", rules.event_set).order("sort_order"),
    ]);
    setEvents(eventRes.data || []);
    setField(fieldRes.data || []);
    setPicks(pickRes.data || []);
    setStandings(standingRes.data || []);
    setCatalog(catalogRes.data || []);
    setError(publicErrorMessage(eventRes.error?.message || standingRes.error?.message || "", ""));
  }

  async function saveRules(event) {
    event.preventDefault();
    const problem = validateTierRules(draft);
    if (problem) { setError(problem); return; }
    setBusy(true);
    const { data, error: saveError } = await supabase.rpc("update_tier_rules", { p_pool: pool.id, p_rules: draft });
    setBusy(false);
    if (saveError) { setError(publicErrorMessage(saveError.message)); return; }
    const next = normalizeTierRules(data || draft);
    setRules(next);
    setDraft(next);
    setError(data?.layout_refused ? TIER_LAYOUT_LOCKED : "");
    await reload();
  }

  async function onGolfer(eventRow, player) {
    const open = tierEventOpen(eventRow);
    if (!open && !canManage) return;
    const mine = picks.filter(row => row.profile_id === editingId && row.pool_event_id === eventRow.id);
    const change = nextPickChange(mine, player.tier, player.player_name, rules.picks_per_tier);
    if (change.action === "reject") { setError(change.reason); return; }
    setBusy(true);
    let result;
    if (change.action === "delete") {
      result = await supabase.from("tier_picks").delete().eq("id", change.id);
    } else if (change.action === "update") {
      result = await supabase.from("tier_picks").update({ player_name: player.player_name, dg_id: player.dg_id }).eq("id", change.id);
    } else {
      result = await supabase.from("tier_picks").insert({
        pool_id: pool.id,
        profile_id: editingId,
        pool_event_id: eventRow.id,
        tier: player.tier,
        slot: change.slot,
        player_name: player.player_name,
        dg_id: player.dg_id,
      });
    }
    setBusy(false);
    if (result.error) { setError(publicErrorMessage(result.error.message)); return; }
    setError("");
    await reload();
  }

  async function patchEvent(eventRow, changes) {
    setBusy(true);
    const { error: saveError } = await supabase.from("tier_pool_events").update(changes).eq("id", eventRow.id);
    setBusy(false);
    if (saveError) { setError(publicErrorMessage(saveError.message)); return; }
    setError("");
    await reload();
  }

  async function addCatalog(row) {
    setBusy(true);
    const { error: saveError } = await supabase.rpc("add_tier_pool_event", { p_pool: pool.id, p_catalog: row.id });
    setBusy(false);
    if (saveError) { setError(publicErrorMessage(saveError.message)); return; }
    setError("");
    await reload();
  }

  async function saveCatalog(row) {
    setBusy(true);
    const { error: saveError } = await supabase.from("season_event_sets").update({
      name: row.name,
      start_date: row.start_date || null,
      end_date: row.end_date || null,
      datagolf_event_id: row.datagolf_event_id === "" || row.datagolf_event_id == null ? null : Number(row.datagolf_event_id),
      included_by_default: !!row.included_by_default,
    }).eq("id", row.id);
    setBusy(false);
    if (saveError) { setError(publicErrorMessage(saveError.message)); return; }
    setError("");
    await reload();
  }

  async function addSeasonEvent(form) {
    setBusy(true);
    const { error: saveError } = await supabase.from("season_event_sets").insert({
      season: pool.season,
      set_key: rules.event_set,
      name: form.name.trim(),
      start_date: form.start_date || null,
      end_date: form.end_date || null,
      datagolf_event_id: form.datagolf_event_id === "" ? null : Number(form.datagolf_event_id),
      included_by_default: true,
      sort_order: catalog.length + 1,
    });
    setBusy(false);
    if (saveError) { setError(publicErrorMessage(saveError.message)); return; }
    setError("");
    await reload();
  }

  async function removeCatalog(row) {
    setBusy(true);
    const { error: saveError } = await supabase.from("season_event_sets").delete().eq("id", row.id);
    setBusy(false);
    if (saveError) { setError(publicErrorMessage(saveError.message)); return; }
    await reload();
  }

  if (loading) {
    return <div style={{ ...card, textAlign: "center", color: "#94a3b8" }}>Loading the pool…</div>;
  }

  const onCard = new Set(events.map(event => String(event.catalog_id)));
  const missing = catalog.filter(row => !onCard.has(String(row.id)));
  const subject = (members || []).find(member => member.id === editingId);
  const editingSelf = editingId === me?.id;
  const cardsExist = picks.length > 0;
  const tap = m ? { minHeight: 44, padding: "10px 14px", fontSize: 14, boxSizing: "border-box" } : null;
  const eventButton = tap ? { ...button, ...tap } : button;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 980 }}>
      <div style={card}>
        <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 22, color: BILLS_WHITE }}>{tierSetLabel(rules.event_set)}</div>
        <p style={{ ...quiet, margin: "8px 0 0" }}>{rulesSummary(rules)} No entry fee.</p>
        {canManage && (
          <form onSubmit={saveRules} style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14, alignItems: "end" }}>
            <Field label="Tiers" value={draft.tier_count} disabled={cardsExist} onChange={value => setDraft({ ...draft, tier_count: Number(value) })} />
            <Field label="Picks per tier" value={draft.picks_per_tier} disabled={cardsExist} onChange={value => setDraft({ ...draft, picks_per_tier: Number(value) })} />
            <Field label="How many count" value={draft.scores_that_count} onChange={value => setDraft({ ...draft, scores_that_count: Number(value) })} />
            <label style={{ fontSize: 11, color: "#64748b" }}>
              Scoring
              <select aria-label="Scoring" value={draft.score_mode} onChange={event => setDraft({ ...draft, score_mode: event.target.value })}
                style={{ ...button, display: "block", marginTop: 4, color: BILLS_WHITE }}>
                <option value="finish">Finish position</option>
                <option value="money">Prize money</option>
              </select>
            </label>
            <label style={{ fontSize: 11, color: "#64748b" }}>
              Tiebreaker
              <select aria-label="Tiebreaker" value={draft.tiebreaker} onChange={event => setDraft({ ...draft, tiebreaker: event.target.value })}
                style={{ ...button, display: "block", marginTop: 4, color: BILLS_WHITE }}>
                <option value="next_best">Next-best finish</option>
                <option value="total">Total of every pick</option>
              </select>
            </label>
            <button type="submit" disabled={busy} style={{ ...eventButton, background: BILLS_RED, color: BILLS_WHITE, border: "none", fontWeight: 700 }}>Save rules</button>
          </form>
        )}
        {canManage && cardsExist && <p style={{ ...quiet, margin: "10px 0 0" }}>{TIER_LAYOUT_LOCKED}</p>}
      </div>

      {error && <div role="alert" style={{ ...card, color: "#f87171" }}>{error}</div>}

      <div style={{ ...card, overflowX: "auto" }}>
        <div style={{ fontSize: 13, color: BILLS_WHITE, fontWeight: 600, marginBottom: 8 }}>Standings</div>
        <p style={{ ...quiet, marginTop: 0 }}>{canManage ? "Use Card to edit to open someone's picks. Everyone sees every card once the first round starts." : "You only see your own golfers until the first round starts. Standings show the score, not the card."}</p>
        {standings.length === 0 ? <div style={quiet}>No scores yet.</div> : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ color: "#64748b", textAlign: "left" }}>
                <th style={th}>#</th>
                <th style={th}>Member</th>
                <th style={th}>Total</th>
                {events.filter(event => event.counts !== false).map(event => <th key={event.id} style={th}>{event.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {standings.map(row => (
                <tr key={row.profile_id} style={{ color: BILLS_WHITE }}>
                  <td style={td}>{row.season_rank}</td>
                  <td style={td}>{row.name}</td>
                  <td style={td}>{formatTierScore(row.season_score, rules.score_mode)}</td>
                  {events.filter(event => event.counts !== false).map(event => {
                    const cell = (row.events || []).find(item => String(item.pool_event_id) === String(event.id));
                    const text = !cell ? "—" : cell.settled ? formatTierScore(cell.counting_score, rules.score_mode) : `${cell.picks_in} in`;
                    return <td key={event.id} style={td}>{text}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {canManage && missing.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {missing.map(row => (
            <button key={row.id} type="button" disabled={busy} onClick={() => addCatalog(row)} style={button}>
              Add {row.name}
            </button>
          ))}
        </div>
      )}

      {canManage && (
        <label style={{ ...quiet, display: "flex", flexDirection: "column", gap: 6 }}>
          Card to edit
          <select aria-label="Card to edit" value={editingId} onChange={event => setEditingId(event.target.value)} style={{ ...button, color: BILLS_WHITE, maxWidth: 320 }}>
            {(members || []).map(member => (
              <option key={member.id} value={member.id}>{member.name}{member.id === me?.id ? " (you)" : ""}</option>
            ))}
          </select>
          {!editingSelf && <span>Editing {subject?.name || "this member"}'s card.</span>}
        </label>
      )}

      {events.length === 0 && (
        <div style={{ ...card, textAlign: "center" }}>
          <div style={{ color: BILLS_WHITE }}>No {tierSetLabel(rules.event_set).toLowerCase()} for {pool.season} yet.</div>
          <p style={quiet}>A platform admin can add them to this season's list. Pools created after that pick them up.</p>
        </div>
      )}

      {events.map(eventRow => {
        const open = tierEventOpen(eventRow);
        const groups = groupTiers(field.filter(row => String(row.pool_event_id) === String(eventRow.id)), rules.tier_count);
        const mine = picks.filter(row => row.profile_id === editingId && String(row.pool_event_id) === String(eventRow.id));
        const chosen = new Set(mine.map(row => row.player_name));
        return (
          <section key={eventRow.id} style={{ ...card, opacity: eventRow.counts === false ? 0.55 : 1 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, color: BILLS_WHITE }}>{eventRow.name}</h2>
                <div style={quiet}>
                  {eventRow.start_date ? `${eventRow.start_date} to ${eventRow.end_date || ""} · ` : ""}
                  {formatTierDeadline(eventRow.pick_deadline)}
                  {open ? " · Picks open" : " · Picks locked"}
                </div>
              </div>
              {canManage && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <button type="button" disabled={busy} onClick={() => patchEvent(eventRow, { picks_locked: !eventRow.picks_locked })} style={eventButton}>
                    {eventRow.picks_locked ? "Unlock" : "Lock picks"}
                  </button>
                  <button type="button" disabled={busy} onClick={() => setRebuild({ eventId: eventRow.id, step: 1, typed: "" })} style={eventButton}>Rebuild tiers</button>
                  <button type="button" disabled={busy} onClick={() => patchEvent(eventRow, { counts: eventRow.counts === false })} style={eventButton}>
                    {eventRow.counts === false ? "Count it" : "Skip this event"}
                  </button>
                  <input aria-label={`${eventRow.name} deadline`} type="datetime-local" defaultValue={localInput(eventRow.pick_deadline)}
                    onBlur={input => patchEvent(eventRow, { pick_deadline: input.target.value ? new Date(input.target.value).toISOString() : null })}
                    style={{ ...eventButton, color: BILLS_WHITE }} />
                </div>
              )}
            </div>
            {mine.length > 0 && !tierEventStarted(eventRow) && (
              <div style={{ ...quiet, marginTop: 10 }}>{cardOwnerLabel(subject?.name, editingSelf)}: {mine.sort((a, b) => a.tier - b.tier || a.slot - b.slot).map(row => row.player_name).join(", ")}</div>
            )}
            {tierEventStarted(eventRow) && (
              <div style={{ ...quiet, marginTop: 10 }}>
                {(members || []).map(member => {
                  const cardPicks = picks.filter(row => row.profile_id === member.id && String(row.pool_event_id) === String(eventRow.id));
                  if (!cardPicks.length) return null;
                  const names = cardPicks.sort((a, b) => a.tier - b.tier || a.slot - b.slot).map(row => row.player_name).join(", ");
                  return <div key={member.id}>{member.name}: {names}</div>;
                })}
              </div>
            )}
            {rebuild?.eventId === eventRow.id && (
              <RebuildWarning
                name={eventRow.name}
                step={rebuild.step}
                typed={rebuild.typed}
                busy={busy}
                onCancel={() => setRebuild(null)}
                onContinue={() => setRebuild({ ...rebuild, step: rebuild.step + 1 })}
                onType={typed => setRebuild({ ...rebuild, typed })}
                onWipe={() => wipeTiers(eventRow)}
              />
            )}
            {notes[eventRow.id] && <div style={{ ...quiet, color: "#fbbf24", marginTop: 8 }}>{notes[eventRow.id]}</div>}
            {groups.every(group => group.players.length === 0) && (
              <button type="button" disabled={busy} onClick={() => onBuild(eventRow)} style={{ ...eventButton, marginTop: 10 }}>Split the field into tiers</button>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
              {groups.map(group => (
                <div key={group.tier}>
                  <div style={{ fontSize: 12, color: "#64748b", marginBottom: 6 }}>Tier {group.tier}{group.tier === 1 ? " · favorites" : group.tier === rules.tier_count ? " · longshots" : ""}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {group.players.map(player => {
                      const selected = chosen.has(player.player_name);
                      return (
                        <button key={player.player_name} type="button" aria-pressed={selected} disabled={busy || (!open && !canManage)}
                          onClick={() => onGolfer(eventRow, player)}
                          style={{
                            ...eventButton,
                            color: selected ? BILLS_WHITE : "#cbd5e1",
                            borderColor: selected ? BILLS_RED : BORDER,
                            background: selected ? "rgba(198,12,48,0.22)" : "rgba(255,255,255,0.04)",
                          }}>
                          {player.player_name}{formatWinPct(player.win_pct) ? ` · ${formatWinPct(player.win_pct)}` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })}

      {platformAdmin && (
          <SeasonList
          season={pool.season}
          setKey={rules.event_set}
          rows={catalog}
          busy={busy}
          onChange={setCatalog}
          onSave={saveCatalog}
          onAdd={addSeasonEvent}
          onRemove={removeCatalog}
        />
      )}
    </div>
  );

  async function wipeTiers(eventRow) {
    if (rebuild?.typed.trim() !== eventRow.name) {
      setError(`Type ${eventRow.name} to wipe every card.`);
      return;
    }
    setBusy(true);
    const wiped = await supabase.rpc("rebuild_tier_field", {
      p_pool: pool.id,
      p_event: eventRow.id,
      p_confirm: rebuild.typed.trim(),
    });
    setBusy(false);
    if (wiped.error) { setError(publicErrorMessage(wiped.error.message)); return; }
    setRebuild(null);
    setError("");
    await reload();
  }

  async function onBuild(eventRow) {
    setBusy(true);
    const built = await supabase.rpc("build_tier_field", { p_pool: pool.id, p_event: eventRow.id });
    setBusy(false);
    if (built.error) { setNotes(prev => ({ ...prev, [eventRow.id]: publicErrorMessage(built.error.message) })); return; }
    setNotes(prev => ({ ...prev, [eventRow.id]: "" }));
    await reload();
  }
}

function Field({ label, value, onChange, disabled = false }) {
  return (
    <label style={{ fontSize: 11, color: "#64748b" }}>
      {label}
      <input aria-label={label} inputMode="numeric" value={value} disabled={disabled} onChange={event => onChange(event.target.value)}
        style={{ ...button, display: "block", width: 88, marginTop: 4, color: BILLS_WHITE, opacity: disabled ? 0.55 : 1 }} />
    </label>
  );
}

function SeasonList({ season, setKey, rows, busy, onChange, onSave, onAdd, onRemove }) {
  const [form, setForm] = useState({ name: "", start_date: "", end_date: "", datagolf_event_id: "" });
  return (
    <section style={card}>
      <h2 style={{ margin: "0 0 6px", fontSize: 16, color: BILLS_WHITE }}>{season} {tierSetLabel(setKey).toLowerCase()} list</h2>
      <p style={{ ...quiet, marginTop: 0 }}>This is the season list for new pools. Pools that already exist keep the events they were created with.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {rows.map(row => (
          <div key={row.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <input aria-label={`${row.name} name`} value={row.name} onChange={event => onChange(rows.map(item => item.id === row.id ? { ...item, name: event.target.value } : item))} style={{ ...button, color: BILLS_WHITE, minWidth: 180 }} />
            <input aria-label={`${row.name} start`} type="date" value={row.start_date || ""} onChange={event => onChange(rows.map(item => item.id === row.id ? { ...item, start_date: event.target.value } : item))} style={{ ...button, color: BILLS_WHITE }} />
            <input aria-label={`${row.name} end`} type="date" value={row.end_date || ""} onChange={event => onChange(rows.map(item => item.id === row.id ? { ...item, end_date: event.target.value } : item))} style={{ ...button, color: BILLS_WHITE }} />
            <input aria-label={`${row.name} event ID`} placeholder="Event ID" value={row.datagolf_event_id ?? ""} onChange={event => onChange(rows.map(item => item.id === row.id ? { ...item, datagolf_event_id: event.target.value } : item))} style={{ ...button, color: BILLS_WHITE, width: 80 }} />
            <label style={{ fontSize: 12, color: "#94a3b8" }}>
              <input type="checkbox" checked={row.included_by_default !== false} onChange={event => onChange(rows.map(item => item.id === row.id ? { ...item, included_by_default: event.target.checked } : item))} /> In new pools
            </label>
            <button type="button" disabled={busy} onClick={() => onSave(row)} style={button}>Save</button>
            <button type="button" disabled={busy} onClick={() => onRemove(row)} style={button}>Remove</button>
          </div>
        ))}
      </div>
      <form onSubmit={event => { event.preventDefault(); if (form.name.trim()) { onAdd(form); setForm({ name: "", start_date: "", end_date: "", datagolf_event_id: "" }); } }}
        style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        <input aria-label="New event name" placeholder="Event name" value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} style={{ ...button, color: BILLS_WHITE, minWidth: 180 }} />
        <input aria-label="New event start" type="date" value={form.start_date} onChange={event => setForm({ ...form, start_date: event.target.value })} style={{ ...button, color: BILLS_WHITE }} />
        <input aria-label="New event end" type="date" value={form.end_date} onChange={event => setForm({ ...form, end_date: event.target.value })} style={{ ...button, color: BILLS_WHITE }} />
        <input aria-label="New event ID" placeholder="Event ID" value={form.datagolf_event_id} onChange={event => setForm({ ...form, datagolf_event_id: event.target.value })} style={{ ...button, color: BILLS_WHITE, width: 110 }} />
        <button type="submit" disabled={busy} style={{ ...button, background: BILLS_RED, color: BILLS_WHITE, border: "none" }}>Add to the list</button>
      </form>
    </section>
  );
}

function RebuildWarning({ name, step, typed, busy, onCancel, onContinue, onType, onWipe }) {
  const warning = `This wipes every pick for ${name}. Those cards cannot be brought back.`;
  return (
    <div role="alert" style={{ marginTop: 12, padding: 12, border: "1px solid rgba(198,12,48,0.45)", borderRadius: 10, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ color: "#fecaca", fontSize: 13, fontWeight: 700 }}>Step {step} of 3. {warning}</div>
      {step < 3 && (
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" onClick={onContinue} style={{ ...button, background: BILLS_RED, color: BILLS_WHITE, border: "none" }}>
            {step === 1 ? "I understand, continue" : "I still want to wipe the cards"}
          </button>
          <button type="button" onClick={onCancel} style={button}>Cancel</button>
        </div>
      )}
      {step === 3 && (
        <form onSubmit={event => { event.preventDefault(); onWipe(); }} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <input aria-label={`Type ${name} to confirm`} value={typed} onChange={event => onType(event.target.value)} placeholder={name} style={{ ...button, color: BILLS_WHITE, minWidth: 220 }} />
          <button type="submit" disabled={busy || typed.trim() !== name} style={{ ...button, background: BILLS_RED, color: BILLS_WHITE, border: "none" }}>Wipe cards and rebuild tiers</button>
          <button type="button" onClick={onCancel} style={button}>Cancel</button>
        </form>
      )}
    </div>
  );
}

function localInput(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const th = { padding: "6px 8px", fontWeight: 600, whiteSpace: "nowrap" };
const td = { padding: "6px 8px", borderTop: `1px solid ${BORDER}`, whiteSpace: "nowrap" };
