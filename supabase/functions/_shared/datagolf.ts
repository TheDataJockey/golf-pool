// Every DataGolf call goes through here: budget, retry, poll log, no key in logs.
// The origin is feeds.datagolf.com. Swap it by constructing createDatagolfAccess
// with another https origin — request handlers never choose the host.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createDatagolfAccess, DATAGOLF_ORIGIN } from "../../../src/lib/datagolfClient.js";

export function serviceClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Supabase service credentials are not set");
  return createClient(url, key);
}

export function datagolfGet(
  supabase: ReturnType<typeof serviceClient>,
  path: string,
  params: Record<string, string | number | null | undefined> = {},
  meta: { eventId?: number | null; year?: number | null } = {},
) {
  const access = createDatagolfAccess({
    supabase,
    key: Deno.env.get("DATAGOLF_API_KEY") ?? "",
    fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
    sleepImpl: (ms: number) => new Promise(resolve => setTimeout(resolve, ms)),
    baseUrl: DATAGOLF_ORIGIN,
  });
  return access.get(path, params, meta);
}

export async function claimJob(supabase: ReturnType<typeof serviceClient>, job: string, freshSeconds: number) {
  const { data, error } = await supabase.rpc("claim_datagolf_job", {
    p_job: job,
    p_fresh: `${freshSeconds} seconds`,
  });
  if (error) throw new Error("could not claim datagolf job");
  return data === true;
}

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const TOURNAMENT_COLUMNS = "id,name,course,start_date,end_date,end_datetime,datagolf_event_id";

// Live round, an event starting within `upcomingDays`, or one that ended within `recentDays`.
export async function findTournamentWindow(
  supabase: ReturnType<typeof serviceClient>,
  options: { upcomingDays?: number; recentDays?: number; liveOnly?: boolean },
) {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);

  if (options.liveOnly) {
    const { data } = await supabase
      .from("tournaments")
      .select(TOURNAMENT_COLUMNS)
      .lte("start_date", today)
      .gte("end_datetime", now.toISOString())
      .eq("is_pool_event", true)
      .limit(1);
    return data?.[0] ?? null;
  }

  if ((options.upcomingDays ?? 0) > 0) {
    const soon = new Date(now.getTime() + (options.upcomingDays ?? 0) * 86400000).toISOString().slice(0, 10);
    const { data } = await supabase
      .from("tournaments")
      .select(TOURNAMENT_COLUMNS)
      .lte("start_date", soon)
      .gte("end_date", today)
      .order("start_date", { ascending: true })
      .limit(1);
    if (data?.length) return data[0];
  }

  if ((options.recentDays ?? 0) > 0) {
    const since = new Date(now.getTime() - (options.recentDays ?? 0) * 86400000).toISOString();
    const { data } = await supabase
      .from("tournaments")
      .select(TOURNAMENT_COLUMNS)
      .gte("end_datetime", since)
      .lt("end_datetime", now.toISOString())
      .order("end_datetime", { ascending: false })
      .limit(1);
    if (data?.length) return data[0];
  }
  return null;
}
