import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HideBrokenPicture } from './hide-broken-picture';

@Component({
  imports: [HideBrokenPicture],
  template: `<img appHideBroken [src]="'/a.png'" alt="" />`,
})
class Host {}

it('hides a picture that did not load, and asks for it again once online', () => {
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const image = (fixture.nativeElement as HTMLElement).querySelector('img')!;
  const asked = vi.spyOn(image, 'src', 'set');
  const cleared = vi.spyOn(image, 'removeAttribute');
  window.dispatchEvent(new Event('online'));
  expect(asked).not.toHaveBeenCalled();

  image.dispatchEvent(new Event('error'));
  fixture.detectChanges();
  expect(image.style.visibility).toBe('hidden');

  window.dispatchEvent(new Event('online'));
  expect(asked).toHaveBeenCalledExactlyOnceWith('/a.png');
  // Without this Safari makes no request.
  expect(cleared).toHaveBeenCalledExactlyOnceWith('src');
  image.dispatchEvent(new Event('load'));
  fixture.detectChanges();
  expect(image.style.visibility).toBe('');
});
