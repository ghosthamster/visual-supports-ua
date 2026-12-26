/**
 * «Перевір розклад»: cards for the way from one activity to the next. The adult hands one over, the
 * pupil takes it to the schedule and puts it under the large card with the same picture. After the
 * Indiana Resource Center for Autism. Nothing is stored here.
 */
export const CHECK_SCHEDULE = {
  id: 'check-schedule',
  titleUk: 'Перевір розклад',
  pageTitle: 'Картки «Перевір розклад» для переходу між заняттями',
  descriptionUk:
    'Картка, яку дитина несе до розкладу, щоб дізнатися, що далі, і велика картка на кишеню з таким самим малюнком.',
} as const;

/** Words for the search of the list, besides the title and the description. */
export const CHECK_SCHEDULE_WORDS =
  'картка переходу перехід між заняттями зміна діяльності перерва кишеня липучка нагадування візуальний';

/** «розклад» of the dictionary. */
export const CHECK_SCHEDULE_PICTURE = 5898;

/** Small cards on the sheet, beside and under the large one (see the grid in the styles). */
export const CHECK_SCHEDULE_CARDS = 8;

export const CHECK_SCHEDULE_STEPS: readonly string[] = [
  'Надрукуйте аркуш, виріжте картки й заламінуйте. Велику прикріпіть біля розкладу дитини, а під нею — кишеню, коробочку чи липучку. Малі тримайте при собі.',
  'Заздалегідь попередьте, що заняття закінчується: таймером або словами «Ще дві хвилини». Якщо дитина ще не розуміє хвилин, скажіть «Ще два рази — і все» або покажіть «Відлік без хвилин» у таймері.',
  'Дайте дитині малу картку. Скажіть лише «Перевір розклад» або не кажіть нічого.',
  'Дитина йде до розкладу, кладе картку в кишеню під таким самим малюнком, дивиться, що далі, і робить це.',
  'Перші рази пройдіть цей шлях разом із дитиною. Далі допомагайте мовчки й поволі відходьте.',
  'Картка завжди веде до того самого місця. Якщо переносите розклад, перенесіть і кишеню.',
  'Картка — не покарання і не спосіб раптово щось припинити. Давайте її і перед приємними заняттями.',
];
