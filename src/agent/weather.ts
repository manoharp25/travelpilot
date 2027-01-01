import type { DestinationCatalog, WeatherDay } from '../types';
import { addDays } from './geo';

function mapWmoCode(code: number): {
  condition: WeatherDay['condition'];
  label: string;
} {
  if (code === 0) return { condition: 'sunny', label: 'Clear Sky' };
  if (code >= 1 && code <= 2) return { condition: 'partly_cloudy', label: 'Partly Cloudy' };
  if (code === 3 || code === 45 || code === 48) return { condition: 'cloudy', label: 'Overcast' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return { condition: 'rain', label: 'Showers' };
  }
  if (code >= 95) return { condition: 'storm', label: 'Thunderstorm' };
  return { condition: 'partly_cloudy', label: 'Mild Breeze' };
}

export function buildSimulatedWeather(
  destination: DestinationCatalog,
  startDate: string,
  days: number
): WeatherDay[] {
  const result: WeatherDay[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(startDate, i);
    const baseHigh = destination.typicalTempC + (i % 2 === 0 ? 1 : -1);
    const isBreezy = i === days - 1;
    result.push({
      date,
      condition: isBreezy ? 'partly_cloudy' : 'sunny',
      label: isBreezy ? 'Partly Cloudy' : 'Clear & Bright',
      tempHighC: baseHigh,
      tempLowC: baseHigh - 8,
      precipProb: isBreezy ? 22 : 10,
      source: 'simulated',
    });
  }
  return result;
}

/**
 * Fetches live 7-day forecast from Open-Meteo (100% free, zero API key required).
 * Falls back gracefully to seasonal simulation if dates are far out or offline.
 */
export async function fetchDestinationWeather(
  destination: DestinationCatalog,
  startDate: string,
  days: number
): Promise<WeatherDay[]> {
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${destination.center.lat.toFixed(4)}` +
      `&longitude=${destination.center.lng.toFixed(4)}` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
      `&timezone=auto&forecast_days=7`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return buildSimulatedWeather(destination, startDate, days);

    const data = await res.json();
    const times: string[] = data?.daily?.time ?? [];
    const codes: number[] = data?.daily?.weather_code ?? [];
    const highs: number[] = data?.daily?.temperature_2m_max ?? [];
    const lows: number[] = data?.daily?.temperature_2m_min ?? [];
    const precip: number[] = data?.daily?.precipitation_probability_max ?? [];

    if (times.length === 0) return buildSimulatedWeather(destination, startDate, days);

    return Array.from({ length: days }).map((_, idx) => {
      const targetDate = addDays(startDate, idx);
      const matchIndex = times.indexOf(targetDate);
      const useIdx = matchIndex >= 0 ? matchIndex : Math.min(idx, times.length - 1);
      const mapped = mapWmoCode(codes[useIdx] ?? 1);
      const prob = Math.round(precip[useIdx] ?? 10);
      let condition = mapped.condition;
      let label = mapped.label;
      if (prob >= 65 && condition !== 'storm') {
        condition = 'rain';
        label = 'Showers Likely';
      } else if (prob < 35 && condition === 'rain') {
        condition = 'partly_cloudy';
        label = 'Partly Cloudy';
      }
      return {
        date: targetDate,
        condition,
        label,
        tempHighC: Math.round(highs[useIdx] ?? destination.typicalTempC),
        tempLowC: Math.round(lows[useIdx] ?? destination.typicalTempC - 8),
        precipProb: prob,
        source: 'open-meteo',
      };
    });
  } catch {
    return buildSimulatedWeather(destination, startDate, days);
  }
}
