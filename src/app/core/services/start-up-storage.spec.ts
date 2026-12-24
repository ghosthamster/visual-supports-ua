import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RecordingRepository } from './recording-repository';
import { startStorageJobs } from './start-up-storage';
import { StorageHealthService } from './storage-health.service';

describe('startStorageJobs', () => {
  it('starts the recording sweep and the request to keep the data', () => {
    const sweepOrphansAtStartup = vi.fn();
    const start = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: RecordingRepository, useValue: { sweepOrphansAtStartup } },
        { provide: StorageHealthService, useValue: { start } },
      ],
    });
    startStorageJobs(TestBed.inject(Injector));
    expect(sweepOrphansAtStartup).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
  });
});
