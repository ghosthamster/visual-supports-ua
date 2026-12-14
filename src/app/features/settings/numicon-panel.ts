import { ChangeDetectionStrategy, Component, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  DEFAULT_NUMICON_COLORS,
  MAX_NUMICON_COUNT,
  MAX_NUMICON_SIGN_COUNT,
  MIN_NUMICON_UNIT_MM,
  MAX_NUMICON_UNIT_MM,
  NUMICON_SIGNS,
  NUMICON_SIGN_NAMES,
  NUMICON_VALUES,
} from '../../core/numicon';
import { NumiconSettingsService } from '../../core/services/numicon-settings.service';
import { NumiconPieceView, NumiconSignView } from '../math/numicon-graphics';

@Component({
  selector: 'app-numicon-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, NumiconPieceView, NumiconSignView],
  templateUrl: './numicon-panel.html',
  styleUrls: ['../library/controls.scss', './panel.scss', './numicon-panel.scss'],
})
export class NumiconPanel {
  private readonly service = inject(NumiconSettingsService);
  protected readonly ready = this.service.loaded;
  protected readonly draft = linkedSignal(() => structuredClone(this.service.settings()));
  protected readonly values = NUMICON_VALUES;
  protected readonly signs = NUMICON_SIGNS;
  protected readonly names = NUMICON_SIGN_NAMES;
  protected readonly max = MAX_NUMICON_COUNT;
  protected readonly maxSigns = MAX_NUMICON_SIGN_COUNT;
  protected readonly minUnit = MIN_NUMICON_UNIT_MM;
  protected readonly maxUnit = MAX_NUMICON_UNIT_MM;
  protected readonly state = signal<'idle' | 'saving' | 'saved' | 'error'>('idle');

  reload() {
    this.state.set('idle');
    return this.service.reload();
  }

  protected reset(index?: number) {
    const draft = this.draft();
    if (index === undefined) draft.colors = [...DEFAULT_NUMICON_COLORS];
    else draft.colors[index] = DEFAULT_NUMICON_COLORS[index];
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
