/** Remembers which one-time seed grants were already applied. */
export interface SeedGrantRepositoryPort {
  /** True when the grant id has already been recorded. */
  isApplied(id: string): Promise<boolean>;
  /**
   * Records the grant id after it was applied. False when another replica
   * recorded it first (not an error: applying is idempotent).
   */
  record(id: string): Promise<boolean>;
}
