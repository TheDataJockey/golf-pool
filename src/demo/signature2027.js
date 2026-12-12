// Public 2027 event list for the demo catalog only.
// The database seed in supabase/migrations is what the live app reads.
// DataGolf ids were confirmed on datagolf.com tournament pages and match
// the 2026 schedule already stored in this app. All nine signature
// events are included by default. None were left unmatched.

export const SIGNATURE_2027 = [
  { name: "AT&T Pebble Beach Pro-Am", datagolf_event_id: 5, start_date: "2027-02-04", end_date: "2027-02-07" },
  { name: "The Genesis Invitational", datagolf_event_id: 7, start_date: "2027-02-18", end_date: "2027-02-21" },
  { name: "Cadillac Championship", datagolf_event_id: 556, start_date: "2027-03-04", end_date: "2027-03-07" },
  { name: "Arnold Palmer Invitational", datagolf_event_id: 9, start_date: "2027-03-18", end_date: "2027-03-21" },
  { name: "RBC Heritage", datagolf_event_id: 12, start_date: "2027-04-15", end_date: "2027-04-18" },
  { name: "Truist Championship", datagolf_event_id: 480, start_date: "2027-05-13", end_date: "2027-05-16" },
  { name: "Memorial Tournament", datagolf_event_id: 23, start_date: "2027-06-03", end_date: "2027-06-06" },
  { name: "Travelers Championship", datagolf_event_id: 34, start_date: "2027-06-24", end_date: "2027-06-27" },
  { name: "THE PLAYERS Championship", datagolf_event_id: 11, start_date: "2027-03-11", end_date: "2027-03-14" },
];

export const MAJORS_2027 = [
  { name: "Masters Tournament", datagolf_event_id: 14, start_date: "2027-04-08", end_date: "2027-04-11" },
  { name: "PGA Championship", datagolf_event_id: 33, start_date: "2027-05-20", end_date: "2027-05-23" },
  { name: "U.S. Open", datagolf_event_id: 26, start_date: "2027-06-17", end_date: "2027-06-20" },
  { name: "The Open", datagolf_event_id: 100, start_date: "2027-07-15", end_date: "2027-07-18" },
];
