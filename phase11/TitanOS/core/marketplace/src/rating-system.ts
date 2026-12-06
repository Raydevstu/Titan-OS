import type {
  MarketplaceRating,
  MarketplaceRatingSummary,
} from '@titan/types';

/**
 * RatingSystem - ratings, reviews and aggregates (014 section 24:
 * 1-5 star scale, reviews, bug reports and suggestions).
 *
 * Ratings are per (package, author): re-rating replaces the previous
 * score. The aggregate carries the average, the count and the full
 * star distribution the UI renders.
 */
export class RatingSystem {
  private readonly ratings = new Map<string, MarketplaceRating>();
  private readonly listeners = new Set<() => void>();

  /** Rate a package (1-5 stars); replaces the author's previous rating. */
  rate(packageId: string, author: string, stars: number, comment: string): MarketplaceRating {
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      throw new RangeError(`rating must be an integer between 1 and 5, got ${stars}`);
    }
    if (author.trim().length === 0) {
      throw new Error('rating author must not be empty');
    }
    const existing = [...this.ratings.values()].find(
      (rating) => rating.packageId === packageId && rating.author === author,
    );
    const now = Date.now();
    const rating: MarketplaceRating = {
      id: existing?.id ?? `rating-${packageId}-${author}`,
      packageId,
      author,
      stars,
      comment: comment.trim().slice(0, 2000),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    if (existing) this.ratings.delete(existing.id);
    this.ratings.set(rating.id, rating);
    this.notify();
    return { ...rating };
  }

  /** Every rating for one package, newest first. */
  list(packageId: string): readonly MarketplaceRating[] {
    return [...this.ratings.values()]
      .filter((rating) => rating.packageId === packageId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((rating) => ({ ...rating }));
  }

  /** One author's rating for a package, or null. */
  byAuthor(packageId: string, author: string): MarketplaceRating | null {
    const rating = [...this.ratings.values()].find(
      (entry) => entry.packageId === packageId && entry.author === author,
    );
    return rating ? { ...rating } : null;
  }

  /** Aggregate summary (average + count + distribution). */
  summary(packageId: string): MarketplaceRatingSummary {
    const ratings = [...this.ratings.values()].filter((rating) => rating.packageId === packageId);
    const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let total = 0;
    for (const rating of ratings) {
      distribution[rating.stars as 1 | 2 | 3 | 4 | 5] += 1;
      total += rating.stars;
    }
    return {
      average: ratings.length === 0 ? 0 : Math.round((total / ratings.length) * 10) / 10,
      count: ratings.length,
      distribution,
    };
  }

  /** Adopt persisted ratings after a restart (boot path). */
  adopt(ratings: readonly MarketplaceRating[]): void {
    for (const rating of ratings) {
      this.ratings.set(rating.id, { ...rating });
    }
    this.notify();
  }

  /** Subscribe to rating changes. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Test seam: drop every rating. */
  clear(): void {
    this.ratings.clear();
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
