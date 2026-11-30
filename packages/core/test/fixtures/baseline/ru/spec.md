# Shop: Техническое задание

> **Не готово:** в модели 3 ошибк(и) и 2 предупрежден(ий). Они указаны рядом с затронутыми записями и в разделе «Проблемы».

*Сгенерировано из каталога Product Creator. Не редактируйте этот файл: измените каталог и сгенерируйте заново.*

*46 текст(ов) ещё не переведены и показаны на основном языке (en), с пометкой EN.*

## Содержание

1. Продукт
2. Фичи
3. Данные
4. Процессы
5. Потоки
6. Изменения
7. Черновики
8. Проблемы

## 1. Продукт

A small shop [EN]

### Видение

Продавать

### Цели

- **G1 Оформление за минуту** — From cart to order [EN]
  *Служат:* Создать заказ (`shop.order.create`), page show [EN] (`web.page.show`), потоки: От заказа до доставки (`shop.delivery`)
- **G2 Fewer mistakes [EN]**
  *Служат:* Создать заказ (`shop.order.create`)
- **G3 Nothing here yet [EN]**

### Участники

| Участник | Описание |
| --- | --- |
| Buyer [EN] |  |
| Clerk [EN] |  |

### Внешние системы

| Система | Описание | Публикует события | Обрабатывает события |
| --- | --- | --- | --- |
| Carrier [EN] |  | `parcel.delivered` | `order.created` |

### Компоненты

| Компонент | События процесса |
| --- | --- |
| API | `cart.ready` |

### События и потоки

```mermaid
flowchart TB
  subgraph s1["От заказа до доставки"]
    direction LR
    n4["ST1 Ordered [EN]"]
    n5["ST2 Отправлен"]
  end
  n1>"order.created"]
  n2("cart read [EN]")
  n3("Создать заказ")
  n6[["Checkout [EN]"]]
  n1 -->|"order.created"| n5
  n2 -->|"cart.ready"| n4
  n4 -->|"order.created"| n5
  n4 -.- n3
  n4 -.- n6
  classDef draft stroke-dasharray: 4 3
  class n4,n5 draft
  classDef problem stroke:#c62828,stroke-width:2px
  class n1,n2,n3 problem
```

*Скруглённый: фича · шестиугольник: внешняя система · параллелограмм: сервис · флажок: событие, которое никто не отправляет или не получает · стрелка: событие · пунктирная линия: работа этапа потока · пунктирная рамка: черновик · красный: есть проблемы*

*Фич не на схеме: 4 — у них нет связей этого вида (см. раздел фич; несвязанные перечислены в «Проблемах»).*

### Глоссарий

| Термин | Определение |
| --- | --- |
| Cart | What a buyer collects [EN] |

## 2. Фичи

### admin

#### user list [EN] (`admin.user.list`)

*реализовано* · Компонент: Admin

### shop

#### cart read [EN] (`shop.cart.read`)

*реализовано* · Компонент: API

**Публикует события:** `cart.ready`

> **Проблемы:**
> - **ошибка**: Calls unknown feature "shop.order.missing" (`calls[0]`)

#### Создать заказ (`shop.order.create`)

*реализовано* · Компонент: API · Задачи: [SHOP-1](https://t.example/issue/SHOP-1)

*Ожидающее изменение: [SHOP-9](#shop-9-receipts-en)*

**Участники:** Buyer [EN]

**Служит целям:** G2 Fewer mistakes [EN], G1 Оформление за минуту

**Требования**

- **R1** Покупатель создаёт заказ

**Критерии приёмки**

- **A1** (покрывает R1): **Дано** a cart [EN]; **Когда** the buyer pays [EN]; **Тогда** an order exists [EN]

**Экраны**

![S1 — Order form [EN]](../screens/shop.order.create/S1.png)

*S1 — Order form [EN]*

> *S2 — Receipt [EN]: скриншота пока нет*

*S2 — Receipt [EN]*

**Бизнес-объекты:** `order` (запись)

> **Проблемы:**
> - предупреждение: Screenshot S2 "Receipt" has no image: run the capture (product-creator spec) (`screens.S2`)

### web

#### page old [EN] (`web.page.old`)

*устарело* · Компонент: Web

#### page show [EN] (`web.page.show`)

*согласовано* · Компонент: Web

**Служит целям:** G1 Оформление за минуту

**Ограничения**

- **C1** *performance* Under 1 s [EN]

**Решения**

- **D1** Static [EN] — Fast [EN] (2026-01-01)

## 3. Данные

### Движение данных

```mermaid
flowchart TB
  n1("Создать заказ")
  n2("order refund [EN]")
  n3[("Order [EN]")]
  n3 -.-> n2
  n1 ==> n3
  classDef draft stroke-dasharray: 4 3
  class n2 draft
  classDef problem stroke:#c62828,stroke-width:2px
  class n1,n2 problem
```

*Толстая стрелка: фича пишет объект · пунктирная: фича его читает · (n): объект, который используют n фич, свёрнут*

### Order [EN] (`order`)

*реализовано* · хранимая сущность · Компонент: API

| Поле | Тип | Описание |
| --- | --- | --- |
| total | `decimal` | Sum [EN] |
| lines | `order.line[]` — Order line [EN] |  |
| sum *(устарело, используйте total)* | `decimal` |  |

**Используется в:** Создать заказ (запись), order refund [EN] (чтение)

### Order total [EN] (`order_total`)

*реализовано* · вычисляемый (не хранится) · Компонент: API

**Вычисляется в:** Создать заказ (`shop.order.create`)

| Поле | Тип | Описание |
| --- | --- | --- |
| sum | `decimal` |  |

### Order line [EN] (`order.line`)

*реализовано* · объект-значение (часть других объектов, отдельно не хранится) · Компонент: API

| Поле | Тип | Описание |
| --- | --- | --- |
| qty | `int` |  |

## 4. Процессы

### Checkout [EN] (`shop.checkout`)

*согласовано*

**Шаги**

1. Создать заказ (`shop.order.create`)
2. order refund [EN] (`shop.order.refund`)

## 5. Потоки

### От заказа до доставки (`shop.delivery`)

*черновик* · Компонент: API

**Цель:** Orders arrive on time [EN]

**Служит целям:** G1 Оформление за минуту

**KPI**

- **K1** Delivered on time [EN] (цель: 95%)

| Этап | Начинается по | Завершается по | Фичи и процессы | Исполнители |
| --- | --- | --- | --- | --- |
| **ST1** Ordered [EN] | `cart.ready` | `order.created` | Создать заказ (`shop.order.create`), Checkout [EN] (`shop.checkout`) |  |
| **ST2** Отправлен | `order.created` | `parcel.delivered` |  | Carrier [EN] |

**Схема**

```mermaid
flowchart TB
  subgraph s1["От заказа до доставки"]
    direction LR
    n4["ST1 Ordered [EN]"]
    n5["ST2 Отправлен"]
  end
  n1>"order.created"]
  n2("cart read [EN]")
  n3("Создать заказ")
  n6[["Checkout [EN]"]]
  n1 -->|"order.created"| n5
  n2 -->|"cart.ready"| n4
  n4 -->|"order.created"| n5
  n4 -.- n3
  n4 -.- n6
  classDef draft stroke-dasharray: 4 3
  class n4,n5 draft
  classDef problem stroke:#c62828,stroke-width:2px
  class n1,n2,n3 problem
```

## 6. Изменения

*Запланированные изменения существующих и новых записей: разделы выше показывают текущее состояние, пока изменение не реализовано.*

### SHOP-10: Remove legacy and add refunds [EN]

*согласовано* · Компонент: API · Задачи: [SHOP-10](https://t.example/issue/SHOP-10)

**Фича order legacy [EN]** (`shop.order.legacy`) — удаляется

**Фича order cancel [EN]** (`shop.order.cancel`) — новая запись

- `bounded_context` shop
- `entity` order
- `action` cancel
- `owner` team-x
- `lifecycle` draft
- `requirements` **R1** A buyer cancels [EN]

> **Проблемы:**
> - **ошибка**: feature "shop.order.legacy" was created after the change proposed it as new. Propose it again on top of the current entry. (`entries[0]`)

### SHOP-9: Receipts [EN]

*черновик* · Компонент: API

**Фича Создать заказ** (`shop.order.create`) — изменяется

- Добавлено: `requirements` **R2** A buyer gets a receipt [EN]

> **Проблемы:**
> - предупреждение: feature "shop.order.create" was created after the change proposed it as new. Propose it again on top of the current entry. (`entries[0]`)

## 7. Черновики

*Ещё не согласовано: эти фичи могут измениться.*

### shop

#### order refund [EN] (`shop.order.refund`)

*черновик* · Компонент: API

**Открытые вопросы**

- **Q1** Partial refunds? [EN]

**Бизнес-объекты:** `order` (чтение)

> **Проблемы:**
> - **ошибка**: Calls unknown feature "shop.order.missing" (`calls[0]`)

## 8. Проблемы

| Уровень | Запись | Поле | Сообщение |
| --- | --- | --- | --- |
| ошибка | `shop.cart.read` | `calls[0]` | Calls unknown feature "shop.order.missing" |
| ошибка | `shop.order.refund` | `calls[0]` | Calls unknown feature "shop.order.missing" |
| ошибка | `SHOP-10` | `entries[0]` | feature "shop.order.legacy" was created after the change proposed it as new. Propose it again on top of the current entry. |
| предупреждение | `SHOP-9` | `entries[0]` | feature "shop.order.create" was created after the change proposed it as new. Propose it again on top of the current entry. |
| предупреждение | `shop.order.create` | `screens.S2` | Screenshot S2 "Receipt" has no image: run the capture (product-creator spec) |
