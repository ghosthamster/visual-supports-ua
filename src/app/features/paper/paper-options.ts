import { APP_LOCAL_STORAGE_KEYS } from '../../core/app-storage';
export const PAPER_KEY = APP_LOCAL_STORAGE_KEYS.paper;

export const TYPES = [
  { id: 'grid', title: 'Клітинка' },
  { id: 'dots', title: 'Крапки' },
  { id: 'ruled', title: 'Лінійка' },
  { id: 'slanted', title: 'Коса лінія' },
  { id: 'triple', title: 'Три лінії (без нахилу)' },
] as const;

export const COLOURS = [
  { value: '#b8b8b8', title: 'Світло-сірий' },
  { value: '#849bb2', title: 'Сіро-блакитний' },
  { value: '#91c5ec', title: 'Блакитний' },
  { value: '#000000', title: 'Чорний' },
] as const;

export const PRESETS = [
  { title: 'Для початківців (широка)', values: { row: 10, gap: 10, slantSpacing: 10 } },
  { title: 'Шкільна (вузька)', values: { row: 4, gap: 6, slantSpacing: 8 } },
];

export const FIELDS = {
  cell: { label: 'Крок сітки, мм', min: 3, max: 30, step: 0.5 },
  every: { label: 'Інтервал у клітинках', min: 2, max: 50, step: 1 },
  spacing: { label: 'Відстань між лініями, мм', min: 6, max: 30, step: 0.5 },
  row: { label: 'Висота рядка, мм', min: 3, max: 20, step: 0.5 },
  gap: { label: 'Проміжок між рядками, мм', min: 2, max: 30, step: 0.5 },
  angle: { label: 'Кут до горизонталі, °', min: 45, max: 85, step: 1 },
  slantSpacing: { label: 'Крок похилих ліній, мм', min: 4, max: 40, step: 0.5 },
  margin: { label: 'Відступ від країв, мм', min: 0, max: 30, step: 0.5 },
  redOffset: { label: 'Від лівого краю, мм', min: 1, max: 100, step: 0.5 },
  pages: { label: 'Кількість сторінок', min: 1, max: 20, step: 1 },
};

export type NumericField = keyof typeof FIELDS;

export interface PaperOptions extends Record<NumericField, number> {
  kind: (typeof TYPES)[number]['id'];
  size: 'A4' | 'A5';
  orientation: 'portrait' | 'landscape';
  colour: (typeof COLOURS)[number]['value'];
  thickness: 0.2 | 0.3 | 0.5;
  boldGrid: boolean;
  middle: boolean;
  helpers: boolean;
  redLine: boolean;
  header: boolean;
}

export const DEFAULTS: PaperOptions = {
  kind: 'grid',
  size: 'A4',
  orientation: 'portrait',
  colour: '#849bb2',
  thickness: 0.3,
  cell: 5,
  boldGrid: false,
  every: 5,
  spacing: 8,
  row: 8,
  gap: 8,
  angle: 65,
  slantSpacing: 10,
  middle: true,
  helpers: false,
  margin: 10,
  redLine: false,
  redOffset: 25,
  header: false,
  pages: 1,
};

export function clampField(key: NumericField, value: number): number {
  const { min, max, step } = FIELDS[key];
  return Math.max(min, Math.min(max, Math.round(value / step) * step));
}

export function parseOptions(raw: string | null): PaperOptions {
  const options = { ...DEFAULTS };
  if (!raw) return options;
  try {
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return options;
    for (const key of Object.keys(FIELDS) as NumericField[]) {
      if (Number.isFinite(saved[key])) options[key] = clampField(key, saved[key]);
    }
    for (const key of ['boldGrid', 'middle', 'helpers', 'redLine', 'header'] as const) {
      if (typeof saved[key] === 'boolean') options[key] = saved[key];
    }
    if (TYPES.some((t) => t.id === saved.kind)) options.kind = saved.kind;
    if (COLOURS.some((c) => c.value === saved.colour)) options.colour = saved.colour;
    if ([0.2, 0.3, 0.5].includes(saved.thickness)) options.thickness = saved.thickness;
    if (saved.size === 'A4' || saved.size === 'A5') options.size = saved.size;
    if (saved.orientation === 'portrait' || saved.orientation === 'landscape') {
      options.orientation = saved.orientation;
    }
    return options;
  } catch {
    return { ...DEFAULTS };
  }
}
