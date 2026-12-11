import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { AppDb } from '../db';
import { APP_DB } from './app-db';
import { newId } from './record-utils';

export function setupTestDb(): AppDb {
  const db = new AppDb('test-' + newId());
  TestBed.configureTestingModule({ providers: [{ provide: APP_DB, useValue: db }] });
  return db;
}
