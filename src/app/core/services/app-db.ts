import { InjectionToken } from '@angular/core';
import { AppDb, db } from '../db';

export const APP_DB = new InjectionToken<AppDb>('APP_DB', { factory: () => db });
