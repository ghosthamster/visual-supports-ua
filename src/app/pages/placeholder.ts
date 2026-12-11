import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

/** Temporary page until the real feature lands. */
@Component({
  selector: 'app-placeholder',
  template: `<p class="placeholder">{{ title }}: у розробці</p>`,
})
export class Placeholder {
  protected readonly title = inject(ActivatedRoute).snapshot.data['title'] ?? '';
}
