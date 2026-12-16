import type { AuthorRow } from '../data-access/submission.repository.js';

export function formatAuthor(author: AuthorRow) {
  return {
    id: author.id,
    displayName: author.displayName,
    avatarUrl: author.avatarUrl,
    active: author.status === 'ACTIVE' && author.deletedAt === null,
  };
}
