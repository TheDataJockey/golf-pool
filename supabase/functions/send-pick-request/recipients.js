// Pure selection for the weekly pick email. One message per person
// per pool. The edge function sends these; this file does not.

export function nextOpenEvent(tournaments, now = new Date()) {
  const instant = now instanceof Date ? now : new Date(now);
  return (tournaments || [])
    .filter(event => event && event.picks_locked !== true && event.is_locked !== true)
    .filter(event => !event.pick_deadline || new Date(event.pick_deadline).getTime() > instant.getTime())
    .slice()
    .sort((a, b) => Number(a.week_number) - Number(b.week_number))[0] || null;
}

function effectiveDeadline(link, event) {
  return link?.pick_deadline || event?.pick_deadline || null;
}

export function buildPickRequests({ event, pools, links, memberships, now = new Date() }) {
  if (!event) return [];
  const instant = now instanceof Date ? now : new Date(now);
  const linkByPool = new Map((links || []).map(link => [link.pool_id, link]));
  const activePools = (pools || []).filter(pool => pool.status === "active");
  const requests = [];

  for (const pool of activePools) {
    const link = linkByPool.get(pool.id);
    if (!link || link.counts === false || link.picks_locked) continue;
    const deadline = effectiveDeadline(link, event);
    if (deadline && new Date(deadline).getTime() <= instant.getTime()) continue;

    for (const membership of memberships || []) {
      if (membership.pool_id !== pool.id || membership.status !== "active") continue;
      const profile = membership.profiles || membership.profile || null;
      const email = profile?.email;
      const name = profile?.name;
      if (!email || !profile?.id && !membership.profile_id) continue;
      const profileId = profile?.id || membership.profile_id;
      const url = `https://baggersgolf.com/pick?bagger=${profileId}&week=${event.week_number}&pool=${encodeURIComponent(pool.slug)}`;
      requests.push({
        to: email,
        poolName: pool.name,
        poolSlug: pool.slug,
        profileId,
        week: event.week_number,
        subject: `⛳ Week ${event.week_number} Pick Request — ${pool.name} — ${event.name}`,
        url,
        name: name || "there",
        event,
      });
    }
  }
  return requests;
}
