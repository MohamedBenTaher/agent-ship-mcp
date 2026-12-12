import type { DesignTokens } from '../domain.js';

export type AppCategory =
  | 'finance'
  | 'travel'
  | 'productivity'
  | 'health'
  | 'food'
  | 'education'
  | 'games'
  | 'utility';

export type CategoryStyle = {
  from: string;
  to: string;
  motif: 'ledger' | 'route' | 'cards' | 'pulse' | 'steam' | 'grid' | 'spark' | 'arc';
  deviceCard: boolean;
  /** Creative layout grammar from the category reference set (docs/CATEGORY-REFERENCES.md). */
  layout: 'split' | 'stacked' | 'immersive';
  /** Headline formula that works in this category's top-listed apps. */
  formula: string;
};

/**
 * Category-informed art direction, based on the patterns in the current App
 * Store / Play charts: outcome-first finance sets, airy travel scenes, tidy
 * productivity cards, energetic health pulses, warm food shots and learning grids.
 */
export function appCategory(description: string): AppCategory {
  const text = description.toLowerCase();
  if (/split|expense|bill|budget|money|finance|owe|debt|invoice|receipt|spend/.test(text)) {
    return 'finance';
  }
  if (/trip|travel|flight|hotel|map|route|vacation|journey|airline/.test(text)) {
    return 'travel';
  }
  if (/task|todo|note|habit|productivity|project|reminder|planner|focus/.test(text)) {
    return 'productivity';
  }
  if (/health|fitness|workout|sleep|meditation|calorie|step|wellness/.test(text)) {
    return 'health';
  }
  if (/food|recipe|restaurant|meal|cook|grocery|coffee|drink/.test(text)) {
    return 'food';
  }
  if (/learn|school|course|study|education|student|language|lesson/.test(text)) {
    return 'education';
  }
  if (/game|play|puzzle|race|quest|arcade|level/.test(text)) {
    return 'games';
  }
  return 'utility';
}

function mix(left: string, right: string, ratio: number): string {
  const a = channels(left);
  const b = channels(right);
  const blended = a.map((value, i) => Math.round(value * (1 - ratio) + (b[i] ?? 0) * ratio));
  return `#${blended.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

function channels(hex: string): number[] {
  const digits = hex.replace('#', '').slice(0, 6);
  return [0, 2, 4].map((offset) => Number.parseInt(digits.slice(offset, offset + 2), 16) || 0);
}

export function categoryStyle(category: AppCategory, tokens: DesignTokens): CategoryStyle {
  const primary = tokens.color.primary;
  const background = tokens.color.background;
  const surface = tokens.color.surface;
  const accent = tokens.color.accent;
  switch (category) {
    case 'finance':
      return {
        from: mix(primary, background, 0.18),
        to: mix(primary, '#14110f', 0.52),
        motif: 'ledger',
        layout: 'split',
        formula: 'Outcome statement with one *highlighted* word (Split bills, *not* friendships)',
        deviceCard: true,
      };
    case 'travel':
      return {
        from: mix(accent, background, 0.42),
        to: mix(primary, '#0b3550', 0.62),
        motif: 'route',
        layout: 'immersive',
        formula: 'Destination or journey outcome (Every trip, *one* ledger)',
        deviceCard: false,
      };
    case 'productivity':
      return {
        from: surface,
        to: mix(background, surface, 0.45),
        motif: 'cards',
        layout: 'stacked',
        formula: 'Calm outcome over tidy proof (Every plan, *in order*)',
        deviceCard: true,
      };
    case 'health':
      return {
        from: mix(primary, '#0c2a24', 0.35),
        to: mix(primary, '#06211b', 0.75),
        motif: 'pulse',
        layout: 'immersive',
        formula: 'Imperative plus measurable outcome (Move *more* today)',
        deviceCard: false,
      };
    case 'food':
      return {
        from: mix(accent, background, 0.32),
        to: mix(primary, '#3a1c0e', 0.45),
        motif: 'steam',
        layout: 'split',
        formula: 'Sensory benefit, never price-led (Good food, *less* waste)',
        deviceCard: true,
      };
    case 'education':
      return {
        from: mix(surface, accent, 0.22),
        to: mix(background, primary, 0.3),
        motif: 'grid',
        layout: 'stacked',
        formula: 'Encouragement plus skill (Learn *anything*, daily)',
        deviceCard: false,
      };
    case 'games':
      return {
        from: mix(primary, '#1c1140', 0.42),
        to: mix(accent, '#0a061a', 0.7),
        motif: 'spark',
        layout: 'immersive',
        formula: 'World or feeling in a few words (A journey in *silence*)',
        deviceCard: false,
      };
    default:
      return {
        from: surface,
        to: background,
        motif: 'arc',
        deviceCard: false,
        layout: 'split',
        formula: 'Plain job statement (Scan, *done*)',
      };
  }
}
