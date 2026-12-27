/*
 * Runs once before the layout checks: every run signs in with fresh demo accounts, and the server allows only
 * 30 an hour from one address, so the test database's rate-limit counters start empty each time
 */
import { MongoClient } from 'mongodb';

export default async function globalSetup() {
  const client = await MongoClient.connect(process.env.E2E_MONGODB_URI || 'mongodb://127.0.0.1:27017');
  try {
    await client.db(process.env.E2E_MONGODB_DB).collection('rate_limits').deleteMany({});
    // Listings left by a run that was stopped halfway would show up twice on Discover
    await client.db(process.env.E2E_MONGODB_DB).collection('events').deleteMany({});
  } finally {
    await client.close();
  }
}
