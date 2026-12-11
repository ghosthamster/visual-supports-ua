import { Board } from '../../../core/models';
import { SymbolImageMap, SymbolLabelMap } from '../board-ui.types';
import { TokenSymbolOption } from '../board-style-controls/board-style-controls';

export interface DemoSymbol {
  id: string;
  arasaacId: number;
  labelUk: string;
  url: string;
}

const arasaacUrl = (id: number): string =>
  `https://static.arasaac.org/pictograms/${id}/${id}_500.png`;

export const DEMO_SYMBOLS: readonly DemoSymbol[] = [
  { id: 'arasaac:2248', arasaacId: 2248, labelUk: 'Вода', url: arasaacUrl(2248) },
  { id: 'arasaac:7141', arasaacId: 7141, labelUk: 'Читати', url: arasaacUrl(7141) },
  { id: 'arasaac:23392', arasaacId: 23392, labelUk: 'Гратися', url: arasaacUrl(23392) },
  { id: 'arasaac:8088', arasaacId: 8088, labelUk: 'Малювати', url: arasaacUrl(8088) },
  { id: 'arasaac:5921', arasaacId: 5921, labelUk: 'Туалет', url: arasaacUrl(5921) },
  { id: 'arasaac:6456', arasaacId: 6456, labelUk: 'Їсти', url: arasaacUrl(6456) },
  { id: 'arasaac:16643', arasaacId: 16643, labelUk: 'Відпочинок', url: arasaacUrl(16643) },
  { id: 'arasaac:28099', arasaacId: 28099, labelUk: 'Планшет', url: arasaacUrl(28099) },
  { id: 'arasaac:2462', arasaacId: 2462, labelUk: 'Яблуко', url: arasaacUrl(2462) },
  { id: 'arasaac:2540', arasaacId: 2540, labelUk: 'Пазл', url: arasaacUrl(2540) },
  { id: 'arasaac:4608', arasaacId: 4608, labelUk: 'Гойдалка', url: arasaacUrl(4608) },
  { id: 'arasaac:3241', arasaacId: 3241, labelUk: 'М’яч', url: arasaacUrl(3241) },
  { id: 'arasaac:24791', arasaacId: 24791, labelUk: 'Музика', url: arasaacUrl(24791) },
  { id: 'arasaac:8508', arasaacId: 8508, labelUk: 'Конструктор', url: arasaacUrl(8508) },
  { id: 'arasaac:25191', arasaacId: 25191, labelUk: 'Книга', url: arasaacUrl(25191) },
  { id: 'arasaac:2752', arasaacId: 2752, labelUk: 'Зірочка', url: arasaacUrl(2752) },
];

export const DEMO_SYMBOL_IMAGES: SymbolImageMap = Object.fromEntries(
  DEMO_SYMBOLS.map((s) => [s.id, s.url]),
);

export const DEMO_SYMBOL_LABELS: SymbolLabelMap = Object.fromEntries(
  DEMO_SYMBOLS.map((s) => [s.id, s.labelUk]),
);

export const DEMO_TOKEN_SYMBOL_OPTIONS: TokenSymbolOption[] = [
  { id: 'arasaac:2752', label: 'Зірочка (ARASAAC)' },
  { id: 'arasaac:2462', label: 'Яблуко' },
  { id: 'arasaac:3241', label: 'М’яч' },
  { id: 'arasaac:24791', label: 'Музика' },
];

export function createDemoBoards(): Board[] {
  const now = Date.now();
  return [
    {
      id: 'demo-first-then',
      type: 'firstThen',
      title: 'Спочатку — Потім',
      items: [
        { symbolId: 'arasaac:7141', heading: 'Спочатку', color: '#d64545', done: false },
        { symbolId: 'arasaac:23392', heading: 'Потім', color: '#2f8f5b', done: false },
      ],
      style: {
        symbolSize: 'L',
        labelPosition: 'below',
        letterCase: 'upper',
        fontFamily: 'Nunito',
        boardColor: '#eef5fc',
        highContrast: false,
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'demo-schedule',
      type: 'schedule',
      title: 'Ранковий розклад',
      header: 'Мій розклад на ранок',
      items: [
        { symbolId: 'arasaac:7141', color: '#2f6fb8', done: true },
        { symbolId: 'arasaac:8088', color: '#7a4eb8', done: false },
        { symbolId: 'arasaac:5921', color: '#1e8a8a', done: false },
        { symbolId: 'arasaac:6456', color: '#d97b29', done: false },
        { symbolId: 'arasaac:16643', color: '#2f8f5b', done: false },
      ],
      style: {
        symbolSize: 'M',
        labelPosition: 'below',
        letterCase: 'upper',
        fontFamily: 'Nunito',
        boardColor: '#edf7f1',
        highContrast: false,
        orientation: 'vertical',
        showDoneColumn: true,
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'demo-token',
      type: 'token',
      title: 'Жетонна дошка',
      header: 'Я працюю на…',
      reward: { symbolId: 'arasaac:28099', color: '#d97b29', done: false },
      items: [
        { symbolId: null, done: true },
        { symbolId: null, done: true },
        { symbolId: null, done: false },
        { symbolId: null, done: false },
        { symbolId: null, done: false },
      ],
      style: {
        symbolSize: 'M',
        labelPosition: 'below',
        letterCase: 'upper',
        fontFamily: 'Nunito',
        boardColor: '#fdf6e7',
        highContrast: false,
        tokenCount: 5,
        tokenShape: 'star',
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'demo-choice',
      type: 'choice',
      title: 'Дошка вибору',
      header: 'Я хочу...',
      items: [
        { symbolId: 'arasaac:2248', color: '#2f6fb8', done: false },
        { symbolId: 'arasaac:2462', color: '#d64545', done: false },
        { symbolId: 'arasaac:2540', color: '#7a4eb8', done: false },
        { symbolId: 'arasaac:4608', color: '#2f8f5b', done: false },
      ],
      style: {
        symbolSize: 'L',
        labelPosition: 'below',
        letterCase: 'upper',
        fontFamily: 'Nunito',
        boardColor: '#f5effb',
        highContrast: false,
      },
      createdAt: now,
      updatedAt: now,
    },
  ];
}
