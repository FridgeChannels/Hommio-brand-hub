export type Wording = {id: string; prompt: string; options: string[]};
export type SurveyVersion = {revision: number; title: string; questions: Wording[]};

// Snapshots describe the wording through that revision. Pause, resume and reward
// saves can advance the revision without changing any question.
export function wordingAt(history: SurveyVersion[] | undefined, revision?: number | null) {
  return history?.find(version => revision == null || revision <= version.revision);
}

export function currentOption(original: Wording | undefined, current: {options: string[] | null}, answer: string) {
  const index = original?.options?.indexOf(answer) ?? -1;
  return index < 0 ? answer : current.options?.[index] ?? answer;
}
