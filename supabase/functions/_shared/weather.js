// Open-Meteo historical archive. No API key.
// Data is CC BY 4.0. The pick screen links to https://open-meteo.com/.
import { aggregateRoundWeather, roundDatesFromStart } from "../../../src/lib/golfHistory.js";

export function archiveUrl({ latitude, longitude, startDate, endDate }) {
  const url = new URL("https://archive-api.open-meteo.com/v1/archive");
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set("start_date", startDate);
  url.searchParams.set("end_date", endDate);
  url.searchParams.set("hourly", "temperature_2m,relative_humidity_2m,precipitation,rain,wind_speed_10m,wind_gusts_10m,wind_direction_10m");
  url.searchParams.set("temperature_unit", "fahrenheit");
  url.searchParams.set("wind_speed_unit", "mph");
  url.searchParams.set("precipitation_unit", "inch");
  url.searchParams.set("timezone", "auto");
  return url;
}

export async function fetchArchiveWeather(fetchImpl, location) {
  if (location.latitude == null || location.longitude == null || !location.startDate) return [];
  const endDate = location.endDate || roundDatesFromStart(location.startDate, 4).at(-1)?.date;
  if (!endDate) return [];
  const response = await fetchImpl(archiveUrl({
    latitude: location.latitude,
    longitude: location.longitude,
    startDate: location.startDate,
    endDate,
  }));
  if (!response.ok) {
    const error = new Error(`open-meteo ${response.status}`);
    error.status = response.status;
    throw error;
  }
  const body = await response.json();
  return aggregateRoundWeather(body.hourly, roundDatesFromStart(location.startDate, 4));
}
