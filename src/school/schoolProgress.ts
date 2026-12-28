/** Which Table School lessons this browser has finished. */
const KEY = 'monopoly-deal:school-done';

export function loadFinishedLessons(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function markLessonFinished(id: string): void {
  const done = loadFinishedLessons();
  if (done.includes(id)) return;
  try { localStorage.setItem(KEY, JSON.stringify([...done, id])); } catch { /* the tick just won't last */ }
}
