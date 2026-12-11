import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { AppDb } from '../db';
import { APP_DB } from './app-db';
import { newId } from './record-utils';

// fake-indexeddb copies records with Node's structuredClone, which only preserves Node's own
// Blob. jsdom's Blob comes back as a plain object on some platforms (seen on Linux CI), so
// specs use the native Blob, as real browsers do with IndexedDB.
const nodeProcess = (globalThis as { process?: { getBuiltinModule?(id: string): unknown } })
  .process;
const nodeBuffer = nodeProcess?.getBuiltinModule?.('node:buffer') as
  | { Blob: typeof Blob }
  | undefined;
if (nodeBuffer) globalThis.Blob = nodeBuffer.Blob;

export function setupTestDb(): AppDb {
  const db = new AppDb('test-' + newId());
  TestBed.configureTestingModule({ providers: [{ provide: APP_DB, useValue: db }] });
  return db;
}
