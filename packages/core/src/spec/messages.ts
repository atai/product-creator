import type { BusinessObjectKind, Lifecycle } from '../types';

/**
 * Labels of the generated spec (PRODUCTCREATOR-35). The catalog content is written in one language
 * (`spec.language` of product-creator.yml); every heading and label of the spec comes from the catalog of that
 * language, never from string literals in the renderers. Adding a language = adding a `Messages` object to
 * CATALOGS. A language without a catalog falls back to English labels (reported in the manifest).
 */
export interface Messages {
  title: string;
  generatedNote: string;
  statusErrors: (errors: number, warnings: number) => string;
  statusWarnings: (warnings: number) => string;
  statusClean: string;
  statusHints: (infos: number) => string;
  contents: string;
  product: string;
  vision: string;
  goals: string;
  actors: string;
  actor: string;
  description: string;
  glossary: string;
  term: string;
  definition: string;
  features: string;
  drafts: string;
  draftsNote: string;
  component: string;
  tickets: string;
  requirements: string;
  acceptance: string;
  /** Results of acceptance criteria (PRODUCTCREATOR-55): marks of a criterion, its evidence and the count per feature */
  acceptanceMarks: { accepted: string; failed: string; outdated: string };
  acceptanceVersion: string;
  acceptanceEvidence: string;
  acceptanceCount: (accepted: number, total: number) => string;
  covers: string;
  /** `refines` of a requirement and `supersedes` of a decision (PRODUCTCREATOR-41) */
  refines: string;
  supersedes: string;
  given: string;
  when: string;
  then: string;
  constraints: string;
  decisions: string;
  superseded: string;
  openQuestions: string;
  screens: string;
  screenNotCaptured: string;
  objects: string;
  read: string;
  write: string;
  apis: string;
  emits: string;
  consumes: string;
  data: string;
  field: string;
  type: string;
  usedBy: string;
  workflows: string;
  steps: string;
  compensation: string;
  systems: string;
  components: string;
  runtimeEvents: string;
  /** Dates of an entry (PRODUCTCREATOR-59) */
  addedAt: string;
  changedAt: string;
  /** Changes (PRODUCTCREATOR-44) */
  changes: string;
  changesNote: string;
  /** Print documents (PRODUCTCREATOR-19) */
  doc: DocMessages;
  /** A spec of a part of the product (PRODUCTCREATOR-38) */
  scopePart: (name: string) => string;
  outsideScope: string;
  outsideNote: string;
  outsideMark: string;
  changesLeftOut: (count: number) => string;
  pendingChange: string;
  entryKind: Record<'feature' | 'business_object' | 'workflow' | 'stream', string>;
  entryNew: string;
  entryRemoved: string;
  entryChanged: string;
  added: string;
  removedItems: string;
  changedItems: string;
  /** A list of an entry in a new order (PRODUCTCREATOR-19) */
  reorderedItems: string;
  staleEntry: string;
  /** Diagrams (PRODUCTCREATOR-51) */
  eventsDiagram: string;
  dataDiagram: string;
  streamDiagram: string;
  diagramLegend: string;
  dataLegend: string;
  notShown: (count: number) => string;
  system: string;
  streams: string;
  goal: string;
  /** Goals of the product an entry serves (PRODUCTCREATOR-46) */
  servesGoals: string;
  servedBy: string;
  streamsLabel: string;
  deprecatedField: (replacedBy?: string) => string;
  kpis: string;
  target: string;
  stage: string;
  entryEvents: string;
  exitEvents: string;
  work: string;
  performedBy: string;
  problems: string;
  severity: string;
  entry: string;
  message: string;
  error: string;
  warning: string;
  /** label per severity, in the Problems table */
  severity_: Record<'error' | 'warning' | 'info', string>;
  none: string;
  priority: Record<'must' | 'should' | 'could', string>;
  lifecycle: Record<Lifecycle, string>;
  objectKind: Record<BusinessObjectKind, string>;
  computedBy: string;
  /** spec in a non-primary language (PRODUCTCREATOR-37) */
  untranslated: (count: number, primary: string) => string;
  untranslatedMark: (primary: string) => string;
}

/** Labels of print documents: parties, document control, the subject of the work, signatures */
export interface DocMessages {
  roles: { customer: string; contractor: string; other: string };
  parties: string;
  partyMissing: string;
  control: string;
  number: string;
  version: string;
  date: string;
  basis: string;
  language: string;
  fingerprint: string;
  scope: string;
  revisions: string;
  revVersion: string;
  revDate: string;
  revSummary: string;
  subject: string;
  subjectNote: string;
  subjectEmpty: string;
  state: { new: string; changed: string; in_place: string };
  removedItems: string;
  clauses: string;
  acceptance: string;
  acceptanceNote: string;
  signatures: string;
  sigPosition: string;
  sigName: string;
  sigBasis: string;
  sigSignature: string;
  sigDate: string;
  sigStamp: string;
  draft: string;
  keyScreens: string;
  goalValue: string;
  alsoServes: (goals: string) => string;
  noGoal: string;
  emptyGoal: string;
  appendix: string;
  overviews: string;
  seeDiagram: (n: number) => string;
  page: string;
  of: string;
  tags: string;
  processes: string;
  outsideFeature: string;
  overviewScopes: string;
  overviewGoals: string;
  linksTitle: string;
  dataTitle: string;
  pageShort: string;
  /** Kinds of constraints as the print documents show them (the Markdown spec keeps the id of the kind) */
  constraintKind: Record<string, string>;
}

const en: Messages = {
  title: 'Specification',
  generatedNote: 'Generated from the Product Creator catalog. Do not edit this file: change the catalog and generate again.',
  statusErrors: (errors, warnings) => `**Not ready:** the model has ${errors} error(s) and ${warnings} warning(s). They are listed next to the affected entries and in “Problems”.`,
  statusWarnings: (warnings) => `The model has ${warnings} warning(s), listed next to the affected entries and in “Problems”.`,
  statusClean: 'The model has no validation problems.',
  statusHints: (infos) => `No errors or warnings; ${infos} design hint(s) in “Problems”.`,
  contents: 'Contents',
  product: 'Product',
  vision: 'Vision',
  goals: 'Goals',
  actors: 'Actors',
  actor: 'Actor',
  description: 'Description',
  glossary: 'Glossary',
  term: 'Term',
  definition: 'Definition',
  features: 'Features',
  drafts: 'Drafts',
  draftsNote: 'Not agreed yet: these features may still change.',
  component: 'Component',
  tickets: 'Tickets',
  requirements: 'Requirements',
  acceptance: 'Acceptance criteria',
  acceptanceMarks: { accepted: 'accepted', failed: 'failed', outdated: 'outdated' },
  acceptanceVersion: 'version',
  acceptanceEvidence: 'evidence',
  acceptanceCount: (accepted, total) => `${accepted} of ${total} criteria accepted`,
  covers: 'covers',
  refines: 'refines',
  supersedes: 'supersedes',
  given: 'Given',
  when: 'When',
  then: 'Then',
  constraints: 'Constraints',
  decisions: 'Decisions',
  superseded: 'superseded',
  openQuestions: 'Open questions',
  screens: 'Screens',
  screenNotCaptured: 'no screenshot yet',
  objects: 'Business objects',
  read: 'read',
  write: 'write',
  apis: 'API',
  emits: 'Emits',
  consumes: 'Consumes',
  data: 'Data',
  field: 'Field',
  type: 'Type',
  usedBy: 'Used by',
  workflows: 'Workflows',
  steps: 'Steps',
  compensation: 'compensation',
  systems: 'External systems',
  components: 'Components',
  runtimeEvents: 'Runtime events',
  addedAt: 'added',
  changedAt: 'changed',
  changes: 'Changes',
  changesNote: 'Planned changes of entries that exist or are new: the entries above show the current state until a change is implemented.',
  pendingChange: 'Pending change',
  entryKind: { feature: 'Feature', business_object: 'Business object', workflow: 'Workflow', stream: 'Stream' },
  entryNew: 'new',
  entryRemoved: 'removed',
  entryChanged: 'changed',
  added: 'Added',
  removedItems: 'Removed',
  changedItems: 'Changed',
  reorderedItems: 'Reordered',
  staleEntry: 'The entry was edited after this proposal: the change must be proposed again.',
  eventsDiagram: 'Events and streams',
  dataDiagram: 'Data flow',
  streamDiagram: 'Diagram',
  diagramLegend: 'Rounded: feature · hexagon: external system · parallelogram: service · flag: event nobody emits or consumes · arrow: event · dotted line: work of a stream stage · dashed: draft · red: has problems',
  dataLegend: 'Thick arrow: the feature writes the object · dotted arrow: the feature reads it · (n): an object used by n features, folded',
  notShown: (count) => `${count} feature(s) are not on this diagram: they have no link of this kind (see the features section; unlinked ones are listed in Problems).`,
  system: 'System',
  streams: 'Streams',
  goal: 'Goal',
  servesGoals: 'Serves goals',
  servedBy: 'Served by',
  streamsLabel: 'streams',
  deprecatedField: (r) => (r ? `deprecated, use ${r}` : 'deprecated'),
  kpis: 'KPIs',
  target: 'target',
  stage: 'Stage',
  entryEvents: 'Starts on',
  exitEvents: 'Ends on',
  work: 'Features and workflows',
  performedBy: 'Performed by',
  problems: 'Problems',
  severity: 'Severity',
  entry: 'Entry',
  message: 'Message',
  error: 'error',
  warning: 'warning',
  severity_: { error: 'error', warning: 'warning', info: 'info' },
  none: 'none',
  priority: { must: 'must', should: 'should', could: 'could' },
  lifecycle: { draft: 'draft', approved: 'approved', implemented: 'implemented', deprecated: 'deprecated', removed: 'removed' },
  objectKind: { entity: 'stored entity', value: 'value object (part of other objects, not stored on its own)', computed: 'computed (not stored)' },
  computedBy: 'Computed by',
  untranslated: (count, primary) => `${count} text(s) are not translated yet and are shown in the primary language (${primary}), marked ${primary.toUpperCase()}.`,
  untranslatedMark: (primary) => primary.toUpperCase(),
  scopePart: (name) => `This spec covers a part of the product, not the whole product: ${name}.`,
  outsideScope: 'Outside this scope',
  outsideNote: 'Features outside the scope that the selected ones call or are called by. They are named here and not described.',
  outsideMark: 'outside this scope',
  changesLeftOut: (count) => `${count} more entr${count === 1 ? 'y' : 'ies'} of this change are outside the scope and left out.`,
  doc: {
    roles: { customer: 'Customer', contractor: 'Contractor', other: 'Party' },
    parties: 'Parties',
    partyMissing: 'To be filled in',
    control: 'Document control',
    number: 'Number',
    version: 'Version',
    date: 'Date',
    basis: 'Basis',
    language: 'Language',
    fingerprint: 'Fingerprint',
    scope: 'Scope',
    revisions: 'Revisions',
    revVersion: 'Version',
    revDate: 'Date',
    revSummary: 'Summary',
    subject: 'Subject of the work',
    subjectNote: 'What is new or changed by this document; everything else is already in place.',
    subjectEmpty: 'Nothing is new or changed: there is nothing to build.',
    state: { new: 'new', changed: 'changed', in_place: 'in place' },
    removedItems: 'Removed',
    clauses: 'Clauses',
    acceptance: 'Acceptance',
    acceptanceNote: 'The criteria below apply to the subject of the work.',
    signatures: 'Signatures',
    sigPosition: 'Position',
    sigName: 'Name',
    sigBasis: 'Acting on the basis of',
    sigSignature: 'Signature',
    sigDate: 'Date',
    sigStamp: 'Stamp',
    draft: 'Draft',
    keyScreens: 'Key screens',
    goalValue: 'Value',
    alsoServes: (goals) => `Also serves ${goals}.`,
    noGoal: 'Features without a goal',
    emptyGoal: 'No features serve this goal yet.',
    appendix: 'Diagrams',
    overviews: 'Overviews',
    seeDiagram: (n) => `Diagram ${n}`,
    page: 'Page',
    of: 'of',
    tags: 'Tags',
    processes: 'Workflows and streams',
    outsideFeature: 'outside',
    overviewScopes: 'Overview by scopes',
    overviewGoals: 'Overview by goals',
    linksTitle: 'links',
    dataTitle: 'data',
    pageShort: 'p.',
    constraintKind: { performance: 'performance', security: 'security', reliability: 'reliability', compatibility: 'compatibility', usability: 'usability', compliance: 'compliance', other: 'other' },
  },
};

const ru: Messages = {
  title: 'Техническое задание',
  generatedNote: 'Сгенерировано из каталога Product Creator. Не редактируйте этот файл: измените каталог и сгенерируйте заново.',
  statusErrors: (errors, warnings) => `**Не готово:** в модели ${errors} ошибк(и) и ${warnings} предупрежден(ий). Они указаны рядом с затронутыми записями и в разделе «Проблемы».`,
  statusWarnings: (warnings) => `В модели ${warnings} предупрежден(ий): они указаны рядом с затронутыми записями и в разделе «Проблемы».`,
  statusClean: 'В модели нет проблем валидации.',
  statusHints: (infos) => `Ошибок и предупреждений нет; ${infos} подсказ(ок) по проектированию в разделе «Проблемы».`,
  contents: 'Содержание',
  product: 'Продукт',
  vision: 'Видение',
  goals: 'Цели',
  actors: 'Участники',
  actor: 'Участник',
  description: 'Описание',
  glossary: 'Глоссарий',
  term: 'Термин',
  definition: 'Определение',
  features: 'Фичи',
  drafts: 'Черновики',
  draftsNote: 'Ещё не согласовано: эти фичи могут измениться.',
  component: 'Компонент',
  tickets: 'Задачи',
  requirements: 'Требования',
  acceptance: 'Критерии приёмки',
  acceptanceMarks: { accepted: 'принят', failed: 'не принят', outdated: 'устарел' },
  acceptanceVersion: 'версия',
  acceptanceEvidence: 'подтверждение',
  acceptanceCount: (accepted, total) => `принято критериев: ${accepted} из ${total}`,
  covers: 'покрывает',
  refines: 'уточняет',
  supersedes: 'заменяет',
  given: 'Дано',
  when: 'Когда',
  then: 'Тогда',
  constraints: 'Ограничения',
  decisions: 'Решения',
  superseded: 'заменено',
  openQuestions: 'Открытые вопросы',
  screens: 'Экраны',
  screenNotCaptured: 'скриншота пока нет',
  objects: 'Бизнес-объекты',
  read: 'чтение',
  write: 'запись',
  apis: 'API',
  emits: 'Публикует события',
  consumes: 'Обрабатывает события',
  data: 'Данные',
  field: 'Поле',
  type: 'Тип',
  usedBy: 'Используется в',
  workflows: 'Процессы',
  steps: 'Шаги',
  compensation: 'компенсация',
  systems: 'Внешние системы',
  components: 'Компоненты',
  runtimeEvents: 'События процесса',
  addedAt: 'добавлено',
  changedAt: 'изменено',
  changes: 'Изменения',
  changesNote: 'Запланированные изменения существующих и новых записей: разделы выше показывают текущее состояние, пока изменение не реализовано.',
  pendingChange: 'Ожидающее изменение',
  entryKind: { feature: 'Фича', business_object: 'Бизнес-объект', workflow: 'Workflow', stream: 'Поток' },
  entryNew: 'новая запись',
  entryRemoved: 'удаляется',
  entryChanged: 'изменяется',
  added: 'Добавлено',
  removedItems: 'Удалено',
  changedItems: 'Изменено',
  reorderedItems: 'Изменён порядок',
  staleEntry: 'Запись изменили после этого предложения: изменение нужно предложить заново.',
  eventsDiagram: 'События и потоки',
  dataDiagram: 'Движение данных',
  streamDiagram: 'Схема',
  diagramLegend: 'Скруглённый: фича · шестиугольник: внешняя система · параллелограмм: сервис · флажок: событие, которое никто не отправляет или не получает · стрелка: событие · пунктирная линия: работа этапа потока · пунктирная рамка: черновик · красный: есть проблемы',
  dataLegend: 'Толстая стрелка: фича пишет объект · пунктирная: фича его читает · (n): объект, который используют n фич, свёрнут',
  notShown: (count) => `Фич не на схеме: ${count} — у них нет связей этого вида (см. раздел фич; несвязанные перечислены в «Проблемах»).`,
  system: 'Система',
  streams: 'Потоки',
  goal: 'Цель',
  servesGoals: 'Служит целям',
  servedBy: 'Служат',
  streamsLabel: 'потоки',
  deprecatedField: (r) => (r ? `устарело, используйте ${r}` : 'устарело'),
  kpis: 'KPI',
  target: 'цель',
  stage: 'Этап',
  entryEvents: 'Начинается по',
  exitEvents: 'Завершается по',
  work: 'Фичи и процессы',
  performedBy: 'Исполнители',
  problems: 'Проблемы',
  severity: 'Уровень',
  entry: 'Запись',
  message: 'Сообщение',
  error: 'ошибка',
  warning: 'предупреждение',
  severity_: { error: 'ошибка', warning: 'предупреждение', info: 'подсказка' },
  none: 'нет',
  priority: { must: 'обязательно', should: 'желательно', could: 'возможно' },
  lifecycle: { draft: 'черновик', approved: 'согласовано', implemented: 'реализовано', deprecated: 'устарело', removed: 'удалено' },
  objectKind: { entity: 'хранимая сущность', value: 'объект-значение (часть других объектов, отдельно не хранится)', computed: 'вычисляемый (не хранится)' },
  computedBy: 'Вычисляется в',
  untranslated: (count, primary) => `${count} текст(ов) ещё не переведены и показаны на основном языке (${primary}), с пометкой ${primary.toUpperCase()}.`,
  untranslatedMark: (primary) => primary.toUpperCase(),
  scopePart: (name) => `Это ТЗ описывает часть продукта, а не весь продукт: ${name}.`,
  outsideScope: 'Вне этой области',
  outsideNote: 'Фичи вне области, которые вызывают выбранные или которые они вызывают. Здесь они только названы, не описаны.',
  outsideMark: 'вне области',
  changesLeftOut: (count) => `Ещё записей этого изменения вне области и не показано: ${count}.`,
  doc: {
    roles: { customer: 'Заказчик', contractor: 'Исполнитель', other: 'Сторона' },
    parties: 'Стороны',
    partyMissing: 'Заполнить',
    control: 'Сведения о документе',
    number: 'Номер',
    version: 'Версия',
    date: 'Дата',
    basis: 'Основание',
    language: 'Язык',
    fingerprint: 'Контрольный код',
    scope: 'Область',
    revisions: 'История версий',
    revVersion: 'Версия',
    revDate: 'Дата',
    revSummary: 'Что изменилось',
    subject: 'Предмет работ',
    subjectNote: 'Что нового или изменено этим документом; всё остальное уже есть.',
    subjectEmpty: 'Нового и изменённого нет: строить нечего.',
    state: { new: 'новое', changed: 'изменено', in_place: 'уже есть' },
    removedItems: 'Удаляется',
    clauses: 'Пункты',
    acceptance: 'Приёмка',
    acceptanceNote: 'Критерии ниже относятся к предмету работ.',
    signatures: 'Подписи',
    sigPosition: 'Должность',
    sigName: 'ФИО',
    sigBasis: 'Действует на основании',
    sigSignature: 'Подпись',
    sigDate: 'Дата',
    sigStamp: 'Печать',
    draft: 'Черновик',
    keyScreens: 'Ключевые экраны',
    goalValue: 'Ценность',
    alsoServes: (goals) => `Служит также: ${goals}.`,
    noGoal: 'Фичи без цели',
    emptyGoal: 'Этой цели пока не служит ни одна фича.',
    appendix: 'Диаграммы',
    overviews: 'Обзорные диаграммы',
    seeDiagram: (n) => `Диаграмма ${n}`,
    page: 'Страница',
    of: 'из',
    tags: 'Теги',
    processes: 'Процессы и потоки',
    outsideFeature: 'вне области',
    overviewScopes: 'Обзор по областям',
    overviewGoals: 'Обзор по целям',
    linksTitle: 'связи',
    dataTitle: 'данные',
    pageShort: 'стр.',
    constraintKind: { performance: 'производительность', security: 'безопасность', reliability: 'надёжность', compatibility: 'совместимость', usability: 'удобство', compliance: 'соответствие требованиям', other: 'прочее' },
  },
};

const de: Messages = {
  title: 'Spezifikation',
  generatedNote: 'Aus dem Product-Creator-Katalog erzeugt. Diese Datei nicht bearbeiten: den Katalog ändern und neu erzeugen.',
  statusErrors: (errors, warnings) => `**Nicht fertig:** Das Modell hat ${errors} Fehler und ${warnings} Warnung(en). Sie stehen bei den betroffenen Einträgen und unter „Probleme“.`,
  statusWarnings: (warnings) => `Das Modell hat ${warnings} Warnung(en), aufgeführt bei den betroffenen Einträgen und unter „Probleme“.`,
  statusClean: 'Das Modell hat keine Validierungsprobleme.',
  statusHints: (infos) => `Keine Fehler oder Warnungen; ${infos} Entwurfshinweis(e) unter „Probleme“.`,
  contents: 'Inhalt',
  product: 'Produkt',
  vision: 'Vision',
  goals: 'Ziele',
  actors: 'Akteure',
  actor: 'Akteur',
  description: 'Beschreibung',
  glossary: 'Glossar',
  term: 'Begriff',
  definition: 'Definition',
  features: 'Funktionen',
  drafts: 'Entwürfe',
  draftsNote: 'Noch nicht abgestimmt: diese Funktionen können sich noch ändern.',
  component: 'Komponente',
  tickets: 'Tickets',
  requirements: 'Anforderungen',
  acceptance: 'Abnahmekriterien',
  acceptanceMarks: { accepted: 'abgenommen', failed: 'fehlgeschlagen', outdated: 'veraltet' },
  acceptanceVersion: 'Version',
  acceptanceEvidence: 'Nachweis',
  acceptanceCount: (accepted, total) => `${accepted} von ${total} Kriterien abgenommen`,
  covers: 'deckt ab',
  refines: 'verfeinert',
  supersedes: 'ersetzt',
  given: 'Gegeben',
  when: 'Wenn',
  then: 'Dann',
  constraints: 'Randbedingungen',
  decisions: 'Entscheidungen',
  superseded: 'ersetzt',
  openQuestions: 'Offene Fragen',
  screens: 'Bildschirme',
  screenNotCaptured: 'noch kein Screenshot',
  objects: 'Geschäftsobjekte',
  read: 'lesen',
  write: 'schreiben',
  apis: 'API',
  emits: 'Sendet',
  consumes: 'Empfängt',
  data: 'Daten',
  field: 'Feld',
  type: 'Typ',
  usedBy: 'Verwendet von',
  workflows: 'Abläufe',
  steps: 'Schritte',
  compensation: 'Kompensation',
  systems: 'Externe Systeme',
  components: 'Komponenten',
  runtimeEvents: 'Laufzeit-Ereignisse',
  addedAt: 'hinzugefügt',
  changedAt: 'geändert',
  changes: 'Änderungen',
  changesNote: 'Geplante Änderungen bestehender und neuer Einträge: die Abschnitte oben zeigen den aktuellen Stand, bis eine Änderung umgesetzt ist.',
  pendingChange: 'Offene Änderung',
  entryKind: { feature: 'Feature', business_object: 'Geschäftsobjekt', workflow: 'Workflow', stream: 'Stream' },
  entryNew: 'neu',
  entryRemoved: 'entfernt',
  entryChanged: 'geändert',
  added: 'Hinzugefügt',
  removedItems: 'Entfernt',
  changedItems: 'Geändert',
  reorderedItems: 'Neue Reihenfolge',
  staleEntry: 'Der Eintrag wurde nach diesem Vorschlag geändert: die Änderung muss neu vorgeschlagen werden.',
  eventsDiagram: 'Ereignisse und Streams',
  dataDiagram: 'Datenfluss',
  streamDiagram: 'Diagramm',
  diagramLegend: 'Abgerundet: Feature · Sechseck: externes System · Parallelogramm: Dienst · Fahne: Ereignis ohne Sender oder Empfänger · Pfeil: Ereignis · gepunktete Linie: Arbeit einer Stream-Stufe · gestrichelter Rahmen: Entwurf · rot: hat Probleme',
  dataLegend: 'Dicker Pfeil: das Feature schreibt das Objekt · gepunktet: es liest es · (n): ein Objekt, das n Features nutzen, zusammengefasst',
  notShown: (count) => `${count} Feature(s) fehlen in diesem Diagramm: sie haben keine Verbindung dieser Art (siehe Features; unverbundene stehen unter Probleme).`,
  system: 'System',
  streams: 'Streams',
  goal: 'Ziel',
  servesGoals: 'Dient den Zielen',
  servedBy: 'Dienen',
  streamsLabel: 'Streams',
  deprecatedField: (r) => (r ? `veraltet, stattdessen ${r}` : 'veraltet'),
  kpis: 'KPIs',
  target: 'Ziel',
  stage: 'Phase',
  entryEvents: 'Beginnt bei',
  exitEvents: 'Endet bei',
  work: 'Funktionen und Abläufe',
  performedBy: 'Ausgeführt von',
  problems: 'Probleme',
  severity: 'Stufe',
  entry: 'Eintrag',
  message: 'Meldung',
  error: 'Fehler',
  warning: 'Warnung',
  severity_: { error: 'Fehler', warning: 'Warnung', info: 'Hinweis' },
  none: 'keine',
  priority: { must: 'muss', should: 'soll', could: 'kann' },
  lifecycle: { draft: 'Entwurf', approved: 'abgestimmt', implemented: 'umgesetzt', deprecated: 'veraltet', removed: 'entfernt' },
  objectKind: { entity: 'gespeicherte Entität', value: 'Wertobjekt (Teil anderer Objekte, nicht eigenständig gespeichert)', computed: 'berechnet (nicht gespeichert)' },
  computedBy: 'Berechnet von',
  untranslated: (count, primary) => `${count} Text(e) sind noch nicht übersetzt und werden in der Hauptsprache (${primary}) gezeigt, markiert mit ${primary.toUpperCase()}.`,
  untranslatedMark: (primary) => primary.toUpperCase(),
  scopePart: (name) => `Diese Spezifikation beschreibt einen Teil des Produkts, nicht das ganze Produkt: ${name}.`,
  outsideScope: 'Außerhalb dieses Umfangs',
  outsideNote: 'Features außerhalb des Umfangs, die die gewählten aufrufen oder von ihnen aufgerufen werden. Sie sind hier nur genannt, nicht beschrieben.',
  outsideMark: 'außerhalb des Umfangs',
  changesLeftOut: (count) => `${count} weitere Einträge dieser Änderung liegen außerhalb des Umfangs und fehlen.`,
  doc: {
    roles: { customer: 'Auftraggeber', contractor: 'Auftragnehmer', other: 'Partei' },
    parties: 'Parteien',
    partyMissing: 'Auszufüllen',
    control: 'Dokumentangaben',
    number: 'Nummer',
    version: 'Version',
    date: 'Datum',
    basis: 'Grundlage',
    language: 'Sprache',
    fingerprint: 'Prüfkennung',
    scope: 'Umfang',
    revisions: 'Versionen',
    revVersion: 'Version',
    revDate: 'Datum',
    revSummary: 'Änderung',
    subject: 'Gegenstand der Arbeit',
    subjectNote: 'Was dieses Dokument neu oder geändert festlegt; alles andere ist schon vorhanden.',
    subjectEmpty: 'Nichts ist neu oder geändert: es gibt nichts zu bauen.',
    state: { new: 'neu', changed: 'geändert', in_place: 'vorhanden' },
    removedItems: 'Entfällt',
    clauses: 'Punkte',
    acceptance: 'Abnahme',
    acceptanceNote: 'Die Kriterien unten gelten für den Gegenstand der Arbeit.',
    signatures: 'Unterschriften',
    sigPosition: 'Position',
    sigName: 'Name',
    sigBasis: 'Handelnd auf Grundlage von',
    sigSignature: 'Unterschrift',
    sigDate: 'Datum',
    sigStamp: 'Stempel',
    draft: 'Entwurf',
    keyScreens: 'Wichtige Bildschirme',
    goalValue: 'Nutzen',
    alsoServes: (goals) => `Dient auch: ${goals}.`,
    noGoal: 'Features ohne Ziel',
    emptyGoal: 'Diesem Ziel dient noch kein Feature.',
    appendix: 'Diagramme',
    overviews: 'Übersichten',
    seeDiagram: (n) => `Diagramm ${n}`,
    page: 'Seite',
    of: 'von',
    tags: 'Tags',
    processes: 'Abläufe und Ströme',
    outsideFeature: 'außerhalb',
    overviewScopes: 'Übersicht nach Bereichen',
    overviewGoals: 'Übersicht nach Zielen',
    linksTitle: 'Verknüpfungen',
    dataTitle: 'Daten',
    pageShort: 'S.',
    constraintKind: { performance: 'Leistung', security: 'Sicherheit', reliability: 'Zuverlässigkeit', compatibility: 'Kompatibilität', usability: 'Bedienbarkeit', compliance: 'Konformität', other: 'Sonstiges' },
  },
};

const CATALOGS: Record<string, Messages> = { en, ru, de };

export const FALLBACK_LANGUAGE = 'en';

/** Labels for a language tag (`pt-BR` → `pt-BR`, then `pt`, then English) */
export function messagesFor(language: string): { messages: Messages; language: string; fallback: boolean } {
  const tag = language.trim();
  for (const candidate of [tag, tag.split('-')[0].toLowerCase()]) {
    if (CATALOGS[candidate]) return { messages: CATALOGS[candidate], language: candidate, fallback: false };
  }
  return { messages: CATALOGS[FALLBACK_LANGUAGE], language: FALLBACK_LANGUAGE, fallback: true };
}

/** Languages that have label catalogs */
export const specLanguages = (): string[] => Object.keys(CATALOGS);
