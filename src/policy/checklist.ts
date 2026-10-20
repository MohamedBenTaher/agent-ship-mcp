import type { ConsoleChecklistItem, PolicyAnswers, Store } from '../domain.js';

export function buildConsoleChecklist(
  stores: Store[],
  answers: PolicyAnswers | undefined,
): ConsoleChecklistItem[] {
  const items: ConsoleChecklistItem[] = [];
  const audience = checklistAudience(stores);
  if (stores.includes('apple')) {
    items.push({
      id: 'policy.age_rating',
      store: 'apple',
      detail: answerDetail('Age rating', answers?.ageRating),
    });
  }
  if (stores.includes('google')) {
    items.push({
      id: 'policy.content_rating',
      store: 'google',
      detail: answerDetail('Play content rating', answers?.contentRating),
    });
  }
  if (audience) {
    items.push({
      id: 'policy.agreements',
      store: audience,
      detail: answerDetail('Agreements', answers?.agreements),
    });
  }
  if (stores.includes('apple')) {
    items.push({
      id: 'policy.export_compliance',
      store: 'apple',
      detail: answerDetail('Export compliance', answers?.exportCompliance),
    });
  }
  if (audience) {
    items.push({
      id: 'policy.category',
      store: audience,
      detail: categoryDetail(answers?.category, stores),
    });
  }
  return items;
}

export function checklistStepsFor(
  items: ConsoleChecklistItem[] | undefined,
  store: Store,
): Array<{ title: string; detail: string }> {
  return (items ?? [])
    .filter((item) => itemApplies(item.store, store))
    .map((item) => ({ title: item.id, detail: item.detail }));
}

export function cleanPolicyAnswers(answers: PolicyAnswers | undefined): PolicyAnswers | undefined {
  if (!answers) {
    return undefined;
  }
  const cleaned: PolicyAnswers = {};
  const ageRating = cleanMap(answers.ageRating);
  const contentRating = cleanMap(answers.contentRating);
  const agreements = cleanMap(answers.agreements);
  const exportCompliance = cleanMap(answers.exportCompliance);
  const category = cleanCategory(answers.category);
  if (ageRating) {
    cleaned.ageRating = ageRating;
  }
  if (contentRating) {
    cleaned.contentRating = contentRating;
  }
  if (agreements) {
    cleaned.agreements = agreements;
  }
  if (exportCompliance) {
    cleaned.exportCompliance = exportCompliance;
  }
  if (category) {
    cleaned.category = category;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function checklistAudience(stores: Store[]): 'apple' | 'google' | 'both' | undefined {
  const apple = stores.includes('apple');
  const google = stores.includes('google');
  if (apple && google) {
    return 'both';
  }
  if (apple) {
    return 'apple';
  }
  if (google) {
    return 'google';
  }
  return undefined;
}

function itemApplies(itemStore: ConsoleChecklistItem['store'], store: Store): boolean {
  switch (itemStore) {
    case 'apple':
    case 'google':
      return itemStore === store;
    case 'both':
      return true;
    default: {
      const unreachable: never = itemStore;
      return unreachable;
    }
  }
}

function answerDetail(label: string, answers: Record<string, string> | undefined): string {
  const stored = formatMap(answers);
  if (!stored) {
    return `${label} is a console form. Supply answers to store them on the packet. They are not posted.`;
  }
  return `${label} answers are stored on the packet and are not posted: ${stored}.`;
}

function categoryDetail(category: PolicyAnswers['category'], stores: Store[]): string {
  const names = categoryNames(category, stores);
  if (category?.confirmed && names) {
    return `Category is confirmed and stored on the packet: ${names}. It is not posted.`;
  }
  if (names) {
    return `Category stays user-confirmed and unsent until you confirm it. Stored names waiting for confirmation: ${names}. It is not posted.`;
  }
  return 'Category stays user-confirmed and unsent until you confirm it. It is not posted.';
}

function categoryNames(category: PolicyAnswers['category'], stores: Store[]): string {
  const names: string[] = [];
  if (stores.includes('apple') && category?.apple) {
    names.push(`Apple ${category.apple}`);
  }
  if (stores.includes('google') && category?.google) {
    names.push(`Google ${category.google}`);
  }
  return names.join(', ');
}

function formatMap(answers: Record<string, string> | undefined): string {
  if (!answers) {
    return '';
  }
  return Object.keys(answers)
    .sort()
    .flatMap((key) => {
      const value = answers[key]?.trim();
      return value ? [`${key}=${value}`] : [];
    })
    .join(', ');
}

function cleanMap(answers: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!answers) {
    return undefined;
  }
  const cleaned: Record<string, string> = {};
  for (const key of Object.keys(answers).sort()) {
    const value = answers[key]?.trim();
    if (value) {
      cleaned[key] = value;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function cleanCategory(category: PolicyAnswers['category']): PolicyAnswers['category'] | undefined {
  if (!category) {
    return undefined;
  }
  const apple = category.apple?.trim();
  const google = category.google?.trim();
  const confirmed = category.confirmed === true;
  if (!apple && !google && !confirmed) {
    return undefined;
  }
  return {
    ...(apple ? { apple } : {}),
    ...(google ? { google } : {}),
    ...(confirmed ? { confirmed: true } : {}),
  };
}
