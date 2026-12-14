import { ChangeDetectionStrategy, Component, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  DEFAULT_NUMBER_SHAPE_COLORS,
  MAX_NUMBER_SHAPE_COUNT,
  MAX_NUMBER_SHAPE_SIGN_COUNT,
  MIN_NUMBER_SHAPE_UNIT_MM,
  MAX_NUMBER_SHAPE_UNIT_MM,
  NUMBER_SHAPE_SIGNS,
  NUMBER_SHAPE_SIGN_NAMES,
  NUMBER_SHAPE_VALUES,
} from '../../core/number-shapes';
import { NumberShapeSettingsService } from '../../core/services/number-shape-settings.service';
import { NumberShapePieceView, NumberShapeSignView } from '../math/number-shape-graphics';

@Component({
  selector: 'app-number-shape-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, NumberShapePieceView, NumberShapeSignView],
  templateUrl: './number-shape-panel.html',
  styleUrls: ['../library/controls.scss', './panel.scss', './number-shape-panel.scss'],
})
export class NumberShapePanel {
  private readonly service = inject(NumberShapeSettingsService);
  protected readonly ready = this.service.loaded;
  protected readonly draft = linkedSignal(() => structuredClone(this.service.settings()));
  protected readonly values = NUMBER_SHAPE_VALUES;
  protected readonly signs = NUMBER_SHAPE_SIGNS;
  protected readonly names = NUMBER_SHAPE_SIGN_NAMES;
  protected readonly max = MAX_NUMBER_SHAPE_COUNT;
  protected readonly maxSigns = MAX_NUMBER_SHAPE_SIGN_COUNT;
  protected readonly minUnit = MIN_NUMBER_SHAPE_UNIT_MM;
  protected readonly maxUnit = MAX_NUMBER_SHAPE_UNIT_MM;
  protected readonly state = signal<'idle' | 'saving' | 'saved' | 'error'>('idle');

  reload() {
    this.state.set('idle');
    return this.service.reload();
  }

  protected reset(index?: number) {
    const draft = this.draft();
    if (index === undefined) draft.colors = [...DEFAULT_NUMBER_SHAPE_COLORS];
    else draft.colors[index] = DEFAULT_NUMBER_SHAPE_COLORS[index];
    this.state.set('idle');
  }

  protected async save() {
    if (this.state() === 'saving') return;
    this.state.set('saving');
    try {
      await this.service.save(this.draft());
      this.state.set('saved');
    } catch {
      this.state.set('error');
    }
  }
}
