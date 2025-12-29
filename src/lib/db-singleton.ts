/**
 * Database Singleton
 *
 * Provides a single DatabaseService instance for the entire application.
 * Ensures consistent database access across main app and dashboard.
 */

import { DatabaseService } from './db';

let instance: DatabaseService | null = null;

/**
 * Get the singleton DatabaseService instance.
 * Creates it if it doesn't exist.
 */
export function getDatabaseService(): DatabaseService {
  if (!instance) {
    instance = new DatabaseService();
  }
  return instance;
}

/**
 * Check if database is initialized.
 */
export function isDatabaseReady(): boolean {
  return instance !== null;
}
