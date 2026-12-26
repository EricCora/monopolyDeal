/** The emoji for a room reaction. The fallback stands in for a missing or unknown one. */
export function reactionEmoji(reaction: string | undefined, fallback = '💬'): string {
  if (reaction === 'nice') return '👏';
  if (reaction === 'wow') return '😮';
  if (reaction === 'gg') return '🏁';
  if (reaction === 'oops') return '😅';
  return fallback;
}
