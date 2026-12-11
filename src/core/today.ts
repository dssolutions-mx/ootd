import { getWeather } from '../adapters/weather.ts';
import type { Db, Settings, TodayPlan } from '../types.ts';
import { composeOutfits } from './compose.ts';
import * as repo from './repo.ts';
import { occasionFor, planToday } from './rules.ts';

/** Everything needed to dress the owner on `date`: filtered candidates plus ranked complete outfits. Shared by the CLI and the web app. */
export async function buildToday(db: Db, settings: Settings, opts: { date: string; occasion?: string }): Promise<TodayPlan> {
  const { date } = opts;
  const [items, outfits, rejections, weather] = await Promise.all([
    repo.listItems(db, { status: 'active' }),
    repo.listOutfits(db, { until: date }), // full history: "last worn" and liked outfits can be older than any window
    repo.listRejections(db),
    settings.city ? getWeather(settings.city, date) : null,
  ]);
  if (items.length === 0) throw new Error('your closet is empty: add clothes with ootd add, or try ootd init --sample');
  const plan = planToday(items, outfits, rejections, { date, occasion: occasionFor(date, settings, opts.occasion), weather, settings });
  plan.suggestions = composeOutfits(plan);
  return plan;
}
