import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RecordingRepository } from './recording-repository';
import { keepStorage, sweepRecordings } from './start-up-storage';
import { StorageHealthService } from './storage-health.service';

describe('start-up storage jobs', () => {
  it('sweep the unused recordings and ask the browser to keep the data', async () => {
    const sweepOrphans = vi.fn().mockResolvedValue([]);
    const start = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: RecordingRepository, useValue: { sweepOrphans } },
        { provide: StorageHealthService, useValue: { start } },
      ],
    });
    const injector = TestBed.inject(Injector);
    await sweepRecordings(injector);
    expect(sweepOrphans).toHaveBeenCalledTimes(1);
    keepStorage(injector);
    expect(start).toHaveBeenCalledTimes(1);
  });
});
