import type { BoardType } from '../../core/models';

export const templates = [
  { type: 'firstThen', title: 'Спочатку → Потім', description: 'Дві дії по черзі' },
  { type: 'schedule', title: 'Розклад', description: 'План дня або заняття' },
  { type: 'token', title: 'Жетонна дошка', description: 'Жетони й винагорода' },
  { type: 'choice', title: 'Дошка вибору', description: 'Кілька варіантів на вибір' },
  { type: 'week', title: 'Тиждень', description: 'Розклад на 5 або 7 днів' },
] as const satisfies readonly { type: BoardType; title: string; description: string }[];
