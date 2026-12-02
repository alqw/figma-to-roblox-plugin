# Figma to Roblox Vide: подробный туториал

Этот плагин берет выбранный UI из Figma и генерирует чистый Luau-модуль для Roblox UI на Vide или React Luau. Сама Roblox-игра не использует TypeScript и roblox-ts. Он лучше всего работает, когда дизайн в Figma собран как Roblox-friendly UI: простые Frames, Text, Auto Layout, понятные названия слоев и минимум сложных эффектов.

## 1. Установка плагина

В папке проекта выполни:

```bash
npm install
npm run build
```

В Figma:

1. Открой любой Figma-файл.
2. Перейди в `Plugins -> Development -> Import plugin from manifest...`. Именно меню **Plugins**, а не **Widgets**.
3. Выбери файл `manifest.json` из этой папки.
4. После этого плагин появится в `Plugins -> Development -> Figma to Roblox Vide`.

Если меняешь код плагина, снова запускай:

```bash
npm run build
```

Потом просто перезапусти плагин в Figma.

Команды npm нужны только для сборки Figma-плагина. Сгенерированные `.luau` модули вставляй в Roblox-проект на Rojo + Wally + Luau.

## 2. Как правильно делать дизайн в Figma

Главное правило: делай UI из Frames. Не используй Group как основной контейнер.

Хороший пример структуры:

```txt
Screen / Shop
  Header
    Title
    Button / Close
      Label
  Content
    Scroll / Items
      Card / Sword
        Icon / Sword
        Name
        Price
        Button / Buy
          Label
  Footer
    Button / Back
      Label
```

Что использовать:

- `Frame` для экранов, панелей, карточек, кнопок и контейнеров.
- `Text` для текста.
- `Auto Layout` для вертикальных и горизонтальных списков.
- `Rectangle` можно, но лучше заменить на `Frame`.
- Иконки и картинки держи отдельными слоями.

Что лучше не использовать в первом проходе:

- `Group` как контейнер.
- сложные masks;
- blur и shadows, если их нужно идеально сохранить;
- сложные vector shapes;
- blend modes;
- слишком сложные component variants.

## 3. Минимальный тестовый экран

Создай в Figma такой UI:

```txt
Screen / MainMenu
  Panel @enter:pop
    Title @enter:fade
    ButtonList
      Button / Play @hover:grow @press:shrink
        Label
      Button / Shop
        Label
      Button / Settings
        Label
```

Настройки:

- `Screen / MainMenu`: Frame, например `1280 x 720`.
- `Panel`: Frame с fill color, corner radius.
- `ButtonList`: Frame с Auto Layout vertical.
- `Button / Play`: Frame, название обязательно содержит `Button`.
- `Label`: Text внутри кнопки.

Выдели `Screen / MainMenu`, запусти плагин и нажми `Export selected`.

## 4. Выбор фреймворка: Vide или React Luau

В секции `Framework` есть поле:

```txt
Framework: Vide / React Luau
```

Выбирай `Vide`, если твой UI-проект уже использует Vide и ты хочешь получить компонент в стиле:

```luau
local vide = require("@pkg/Vide")
local create = vide.create
```

Выбирай `React Luau`, если проект использует React Luau / ReactRoblox. Тогда плагин сгенерирует:

```luau
local React = require("@pkg/React")
local ReactRoblox = require("@pkg/ReactRoblox")
local e = React.createElement
```

Для React Luau экспорт возвращает таблицу:

```luau
return {
    Component = App,
    mount = mount,
}
```

Можно сразу смонтировать UI:

```luau
local GeneratedUi = require(path.to.GeneratedUi)
local root = GeneratedUi.mount(player.PlayerGui)
```

Или использовать компонент внутри своего React дерева:

```luau
local React = require("@pkg/React")
local GeneratedUi = require(path.to.GeneratedUi)

return React.createElement(GeneratedUi.Component)
```

Если пакеты лежат не в `ReplicatedStorage.Packages`, поменяй поля:

```txt
Vide require path
React Luau require path
ReactRoblox require path
```

### Return-таблица модуля (mobileOnly / ignoreGuiInset)

По умолчанию Vide-модуль возвращает компонент напрямую — `return App` (React всегда возвращает `return { Component = App, mount = mount }`). Две опции в секции `Framework` добавляют метаданные, которые читает твой игровой фреймворк, и переключают Vide на таблицу `{ render = App, … }`:

- **Mobile-only module** (галочка) → добавляет `mobileOnly = true`.
- **ignoreGuiInset (return field)** (селект: *Don't add* / *false* / *true*) → добавляет `ignoreGuiInset = false|true`. Это селект, а не галочка, потому что у поля три состояния (не добавлять / явный `false` / явный `true`).

```luau
-- Vide, ignoreGuiInset = false
return {
    render = App,
    ignoreGuiInset = false,
}

-- Vide, оба
return {
    render = App,
    mobileOnly = true,
    ignoreGuiInset = true,
}

-- React (к таблице { Component, mount } просто добавляются поля)
return {
    Component = App,
    mount = mount,
    mobileOnly = true,
    ignoreGuiInset = false,
}
```

## 5. Story preview (Flipbook / Storyteller / Hoarcekat)

В секции `Framework` включи:

```txt
Generate .story.luau (Flipbook): on
```

После экспорта плагин создаст второй файл:

```txt
App.story.luau
```

Story-файл **самодостаточный**: внутри него лежит полная копия UI, сгенерированная **без `ScreenGui`** (как обычный Frame — превью-панель сторибука не может содержать `ScreenGui`), плюс тонкая обёртка `return function(target) ... end`. Никакого `require(script.Parent.App)` — клади его в любое место в Rojo-дереве. Поэтому в **основном модуле нет ветки `if props.storyMode`** — он генерируется один раз и остаётся чистым.

Формат `function(target) -> cleanup` совместим с Flipbook, Storyteller и Hoarcekat (общая конвенция Roblox-сторибуков). Сами эти плагины сканируют ModuleScripts с `.story` в имени.

Для **Vide** генерируется:

```luau
return function(target: Instance)
    return vide.mount(function()
        return App()
    end, target)
end
```

`vide.mount` создаёт реактивный scope, парентит UI к `target` и возвращает destroy-функцию. Сторибук вызывает её при unmount, и Vide корректно убирает все эффекты/spring-подписки.

Для **React Luau**:

```luau
return function(target: Instance)
    local root = ReactRoblox.createRoot(target)
    root:render(React.createElement(App))
    return function()
        root:unmount()
    end
end
```

UI в story сгенерирован без `ScreenGui`, поэтому сторибук рендерит его прямо в свой preview-frame.

## 6. Правила названий слоев

Плагин понимает тип слоя по имени.

```txt
Button / Play
Btn / Buy
CTA / Claim
```

Станет `TextButton`.

```txt
ImageButton / Close
IconButton / Settings
Image-btn / Avatar
Icon-btn / Menu
```

Станет `ImageButton`.

```txt
Scroll / Items
Scrolling / Inventory
ScrollFrame / Rewards
ScrollingFrame / ShopList
```

Станет `ScrollingFrame`.

Ключевое слово можно писать отдельным словом (`Leave Button`, `leave_btn`, `Button / Play`) **или последним словом в camelCase/PascalCase**:

```txt
LeaveButton        → TextButton
PlayBtn            → TextButton
ShopImageButton    → ImageButton
ItemsScrollFrame   → ScrollingFrame
```

В camelCase считается только **последнее** слово, поэтому `ButtonLabel`, `ButtonIcon`, `ButtonContainer` (части кнопки) кнопками не становятся. Слои с `@pressed` тоже никогда не становятся кнопками — иначе они перехватывали бы нажатие у своей кнопки.

Обычные Frames станут `Frame`, Text станет `TextLabel`, картинки и векторы станут `ImageLabel`.

### Имена инстансов: по умолчанию PascalCase

`Name` каждого инстанса в Roblox приводится к **PascalCase** (`Framework -> Instance names`): `leave button` → `LeaveButton`, `Button / Primary` → `ButtonPrimary`, `shop_item-2` → `ShopItem2`, `HUD bar` → `HUDBar`. Теги удаляются заранее. Вариант `Keep Figma layer names` оставляет имена как в Figma. Ключи ассетов и имена PNG всегда берутся из исходного имени слоя.

## 7. Адаптивность

В плагине есть секция `Sizing`.

Рекомендуемые настройки:

```txt
Sizing: Percent scale
Root frame: Fill parent
Use Figma anchors: on
Auto-scale to design resolution: on
```

Что это значит:

- `Percent scale` генерирует `UDim2.fromScale(...)`.
- `Pixel offset` генерирует `UDim2.fromOffset(...)`.
- `Fill parent` делает root frame размером `UDim2.fromScale(1, 1)`, плюс центрирует якорь по `(0.5, 0.5)` — чтобы леттербокс от `UIAspectRatioConstraint` был симметричным.
- `Use Figma anchors` пытается сохранить Figma constraints как Roblox `AnchorPoint`.
- `Auto-scale to design resolution` — самое важное для адаптива. На корневом фрейме навешиваются два action'а:
  - `attachAutoScale(designWidth, designHeight, screenScale)` слушает `AbsoluteSize` и обновляет источник `screenScale`. Используется реактивно для `UITextSizeConstraint.MinTextSize/MaxTextSize` (`function() return X * screenScale() end` / `screenScale:map(...)`).
  - `attachPixelAutoScale(designWidth)` обходит всех потомков, запоминает дизайн-`Thickness` каждого `UIStroke` и дизайн-`CornerRadius` каждого `UICorner`. На любое изменение `AbsoluteSize` корневого фрейма пересчитывает по формуле `original × (root.AbsoluteSize.X / designWidth)`. Новые stroke/corner (добавленные позже через DescendantAdded) подхватываются автоматически. Работает **и под ScreenGui** (где root.AbsSize ≈ viewport с учётом `UIAspectRatioConstraint`), **и в storybook preview** (где root.AbsSize = размер preview-фрейма) — strokes и corners реактивно подстраиваются под текущий контейнер в обоих случаях.
- `UICorner.CornerRadius` и `UIStroke.Thickness` эмитятся как **дизайн-пиксели** (`UDim.new(0, 20)`, `Thickness = 20`). Runtime-walker сверху сам приводит их к правильному размеру под текущий контейнер.
- `UIListLayout.Padding`, `UIPadding.Padding*` — эмитятся как **Scale UDim** (`UDim.new(0.04, 0)` и т.д.), Roblox сам считает `Scale × parent.AbsoluteSize.<axis>` без всякой реактивности.
- `UICorner.CornerRadius` — **фиксированный пиксель** из дизайна (`UDim.new(0, 20)`), как в Figma.
- На дизайн-вьюпорте (например 1920×1080) `screenScale = 1`, на 1280×720 — `0.667`, на 4K — `2.0`. UI пропорционально подстраивается без двойного скейла с `UDim2.fromScale`.

Для большинства игровых UI лучше начинать с `Percent scale` + `Auto-scale to design resolution`.

### Auto Layout: Hug contents → AutomaticSize

Плагин читает из Figma свойства **`layoutSizingHorizontal` / `layoutSizingVertical`** для каждого фрейма (значения `Hug contents`, `Fill container`, `Fixed`). Если ось стоит `Hug`, эмитится соответствующий `Enum.AutomaticSize`:

| Figma Resizing | Roblox emit |
| --- | --- |
| W: Hug + H: Hug | `AutomaticSize = Enum.AutomaticSize.XY` |
| H: Hug | `AutomaticSize = Enum.AutomaticSize.Y` |
| W: Hug | `AutomaticSize = Enum.AutomaticSize.X` |
| Fixed / Fill | без `AutomaticSize` |

С `AutomaticSize.Y` высота контейнера = сумма размеров детей + `UIPadding.PaddingTop/Bottom` + `UIListLayout.Padding × (n − 1)`. Не будет ни оверфлоу, ни пустого пространства — отступы внутри Auto Layout считываются и применяются точно как в Figma.

## 8. Constraints

В секции `Constraints & text` можно включить:

- `UIAspectRatioConstraint`
- `UISizeConstraint`
- min/max scale

Рекомендуемые настройки:

```txt
Aspect ratio: All nodes
UISizeConstraint: off
```

`All nodes` — дефолт. На корневом фрейме это сохранит 16:9 (или другое из дизайна) на любом экране, на ультравайде/мобиле появится симметричный летtербокс вместо растягивания. На детях держит пропорции карточек/кнопок из дизайна.

Если используешь динамические списки с UIListLayout где контент меняется в рантайме, переключи на `Images only` — `All nodes` может конфликтовать с авто-ресайзом по контенту.

`UISizeConstraint` включай, если UI слишком сильно сжимается или растягивается на разных экранах — это пиксельный пол/потолок размеров.

## 9. Text

### Шрифты

Плагин берёт шрифт из Figma и ставит его через `FontFace` — с весом (Thin…Heavy) и курсивом:

```luau
FontFace = Font.new("rbxasset://fonts/families/FredokaOne.json", Enum.FontWeight.Regular, Enum.FontStyle.Normal),
```

Поддерживаются все встроенные шрифты Roblox: Montserrat, Roboto, Roboto Condensed/Mono, Nunito, Oswald, Ubuntu, Fredoka One, Luckiest Guy, Bangers, Source Sans Pro, Builder Sans, Arimo, Merriweather, Titillium Web, Josefin Sans, Press Start 2P и другие. Если шрифта в Roblox нет (например Inter), ставится **Gotham**, а в `Warnings` появляется предупреждение. Если в одном текстовом слое несколько шрифтов, берётся шрифт первого символа.

### Размер текста

В Figma «font size» — это размер буквы (em), а в Roblox `TextSize` — это **полная высота строки**. Поэтому плагин пересчитывает размер под конкретный шрифт: Figma 48px Fredoka One → `TextSize ≈ 58`. С включённым `Auto-scale to design resolution` (по умолчанию) размер ставится точно и масштабируется с экраном:

```luau
TextSize = function() return 58.08 * screenScale() end,
```

`TextScaled + UITextSizeConstraint` используются только когда auto-scale выключен: `TextScaled` подгоняет текст под высоту бокса и делал бы его мельче, чем в Figma.

### Line height

- **Однострочный текст** (кнопки, счёт, заголовки): ставь line height **100%** — плагин сам центрирует строку в боксе так же, как Figma.
- **Многострочный текст**: line height не меньше «естественной» строки шрифта — примерно 120–125% для большинства шрифтов (Fredoka One 121%, Montserrat 122%, Roboto 118%, Nunito 137%, Oswald 149%). Roblox не умеет сжимать строки плотнее — если поставить меньше, в `Warnings` будет предупреждение. `Auto` тоже подходит.

## 10. Layout-секция (UIListLayout, UIPadding, UIGradient)

Плагин может генерировать:

- `UICorner`
- `UIStroke`
- `UIGradient`
- `UIListLayout`
- `UIPadding`
- `UIAspectRatioConstraint`
- `UISizeConstraint`
- `UITextSizeConstraint`
- `UIScale`

Для Auto Layout в Figma он создает `UIListLayout` и `UIPadding`.

Пример:

```txt
ButtonList
  Button / Play
  Button / Shop
  Button / Settings
```

Если `ButtonList` использует Auto Layout vertical, Roblox получит `UIListLayout` с `FillDirection = Vertical`.

### Новые возможности Roblox UI (переносятся автоматически)

| В Figma | В Roblox |
| --- | --- |
| Drop shadow / Inner shadow | `UIShadow` (`Offset`, `BlurRadius`, `Spread`, `Inset`); на тексте — тень букв (`Mode = Text`) |
| Разные радиусы углов | `UICorner` с `TopLeftRadius` / `TopRightRadius` / `BottomRightRadius` / `BottomLeftRadius` |
| Radial gradient | `UIGradient` с `Type = Elliptical` (+ `Offset` и `Scale` по ручкам градиента) |
| Angular gradient | `UIGradient` с `Type = Conical` (угол старта стоит проверить в Studio) |
| Diamond gradient | приближается `Elliptical` (точного аналога нет) |
| Stroke Inside / Center / Outside | `UIStroke.BorderStrokePosition = Inner / Center / Outer` — размер элемента не меняется |
| Auto Layout → Wrap | `UIListLayout.Wraps = true` |
| Auto Layout → Space between | `HorizontalFlex` / `VerticalFlex = SpaceBetween` |
| Ребёнок с «Fill container» | `UIFlexItem` (`FlexMode = Fill`, по поперечной оси `ItemLineAlignment = Stretch`) |

Что важно знать:

- Тени, offset и blur с auto-scale задаются в Scale-единицах (`UDim2.fromScale`), поэтому масштабируются вместе с элементом.
- Тень на слое **без заливки и обводки** не переносится: в Figma она повторяет детей, а `UIShadow` нарисовал бы тень пустого прямоугольника. Повесь тень на слой с заливкой. У картинок и векторов тень уже «запечена» в PNG.
- Layer blur / Background blur в Roblox UI пока нет — будет предупреждение.
- У переносимого Wrap в Roblox один `Padding` и для элементов, и для строк — если в Figma они разные, будет предупреждение.
- Кнопки получают `ApplyStrokeMode = Border`, чтобы обводка рисовалась по рамке, а не по пустому тексту `TextButton`.

## 11. Анимации

В секции `Animations` выбери:

```txt
Provider: Ripple
Animate buttons: on
Use @hover tags: on
Center AnchorPoint on animated: on
Hover tint: 0.15
Press tint: 0.2
```

Опция `Center AnchorPoint on animated` ставит `AnchorPoint = (0.5, 0.5)` на любую ноду с анимацией, чтобы `UIScale` рос из центра, а не из угла. Без неё кнопка при hover расширялась бы вправо-вниз.

`Hover tint` / `Press tint` — сила цветового эффекта (0.15 = 15 % сдвига к белому/чёрному). Применяется к `@hover:lighten/darken` и `@press:lighten/darken`.

Кнопки будут анимироваться автоматически. Для ручного контроля добавляй теги в названия слоев:

```txt
Button / Play @hover:grow @press:shrink
Button / Shop @animate @press:darken
Button / Settings @hover:grow @hover:lighten @press:shrink @press:darken
Panel @enter:pop
Title @enter:fade
Icon / Gem @animate
```

Эффекты делятся на **два независимых канала**, которые можно комбинировать на одной ноде:

**Scale-эффекты (изменение размера через UIScale):**

| Тег | Что делает |
| --- | --- |
| `@hover:grow` | увеличить при наведении |
| `@hover:shrink` | уменьшить при наведении |
| `@press:grow` | увеличить при нажатии |
| `@press:shrink` | уменьшить при нажатии |
| `@enter:pop` | «выпрыгивает» при появлении |
| `@enter:fade` | плавно появляется |
| `@leave:fade` | плавно исчезает при скрытии |
| `@leave:pop` / `@leave:shrink` / `@leave:grow` | «схлопывается»/«разлетается» при скрытии |
| `@animate` | шорткат для `@hover:grow + @press:shrink` |

**Color-эффекты (изменение BackgroundColor3):**

| Тег | Что делает |
| --- | --- |
| `@hover:lighten` | посветлеть при наведении (сдвиг к белому) |
| `@hover:darken` | потемнеть при наведении |
| `@press:lighten` | посветлеть при нажатии |
| `@press:darken` | потемнеть при нажатии |

Алиасы: `lighter`, `brighten` = `lighten`; `darker`, `dim` = `darken`.

Сочетания работают одновременно на одном фрейме. Например `Button / Play @hover:grow @hover:lighten @press:shrink @press:darken` запустит четыре независимых Ripple-spring'и: scale-spring и tint-spring, каждая со своими hover и press целями. Если хочешь только цвет без скейла — пиши только tint-теги: `Button / Quiet @press:darken`.

Tint перекрашивает не только фон, но и текст и картинки внутри кнопки (см. «Анимация родителя» ниже).

**Наклон (Rotation):**

| Тег | Что делает |
| --- | --- |
| `@hover:tilt` | наклониться на несколько градусов при наведении |
| `@press:tilt` | наклониться при нажатии (в другую сторону) |

Угол — настройка `Tilt °` (по умолчанию 6). Комбинируется со scale и tint: `PlayButton @hover:grow @hover:tilt`.

**Движение при появлении/уходе:**

| Тег | Что делает |
| --- | --- |
| `@enter:slide-up` | выезжает снизу вверх + проявляется |
| `@enter:slide-down` / `slide-left` / `slide-right` | то же с другой стороны |
| `@enter:spin` | влетает с поворотом + проявляется |
| `@leave:slide-up` / `slide-down` / `slide-left` / `slide-right` | уезжает в эту сторону + исчезает |
| `@leave:spin` | улетает с поворотом + исчезает |

Дистанция — настройка `Slide px` (по умолчанию 40 design px). Slide двигает `Position`, поэтому внутри Auto Layout (где позицию задаёт layout) остаётся только fade.

### Точные значения: `эффект[значение]`

Любому эффекту можно прямо в теге указать значение в квадратных (или круглых) скобках — оно перекрывает настройки плагина:

```txt
PlayButton @hover:tilt[-50] @press:tilt[15]
Card @hover:grow[110%] @press:shrink[90%] @hover:lighten[30%]
Panel @enter:slide-up[100%] @leave:slide-left[120px]
Coin @idle:pulse[10%,2s] @idle:float[12px,3s]
```

Единицы: `%`, `px`, `x` (множитель), `deg` / `°` (градусы), `s` / `ms` (период для idle). Число без единицы понимается в «родной» единице эффекта. Период пишется через запятую.

| Эффект | Значение |
| --- | --- |
| `tilt[-50]` | градусы: `+` по часовой стрелке, `−` против |
| `grow[110%]`, `shrink[90%]` | масштаб: `110%`, `1.1`, `1.1x` или `110` — одно и то же |
| `@enter:pop[70%]` | с какого масштаба появляется (`@leave:shrink[50%]` — до какого уходит) |
| `lighten[30%]`, `darken[0.2]` | сила перекраски |
| `slide-up[120px]` | дистанция в px; `[100%]` — на свою высоту (для left/right — на ширину) |
| `spin[360]` | на сколько градусов прокрутиться; минус — в другую сторону |
| `@idle:pulse[10%,2s]` | амплитуда и период |
| `@idle:float[12px,3s]` | px или % своей высоты, период |
| `@idle:shake[8px]` | px или % своей ширины |
| `@idle:wiggle[15,1.5s]` | градусы и период |
| `@idle:spin[-45]` | градусов в секунду (минус — против часовой); `[2s]` — один оборот за 2 с |
| `@stagger:pop[80%]` | эффект детей вместе со значением |

### Idle-анимации (`@idle`)

Крутятся всё время, пока элемент на экране. Можно комбинировать: `Coin @idle:pulse @idle:float`.

| Тег | Что делает |
| --- | --- |
| `@idle:pulse` | мягко «дышит» масштабом (±5%) |
| `@idle:float` | плавно покачивается вверх-вниз |
| `@idle:spin` | непрерывно вращается (оборот за 4 с) |
| `@idle:wiggle` | короткое покачивание раз в 2.4 с — привлекает внимание |
| `@idle:shake` | короткая тряска в стороны раз в 2.4 с |

Все idle-анимации на экране работают от одних часов (`useClock`), это дёшево.

### Анимация родителя и `@static`

Анимация родителя теперь действует на **всё поддерево**:

- `@enter:fade` / `@leave:fade` на панели проявляет и прячет и её содержимое (текст, картинки, обводки, тени), а не только фон;
- `@hover:lighten` / `@press:darken` на кнопке перекрашивает и её текст, и иконку;
- scale-эффекты (`pop`, `grow`, `shrink`) и так масштабируют всё содержимое.

Чтобы исключить ребёнка, добавь ему **`@static`** (или `@noanim`). Он и его дети не тускнеют, не перекрашиваются и сохраняют размер (компенсирующий `UIScale`), пока родитель анимируется. Двигаться вместе с родителем он продолжает.

```txt
Reward Card @enter:pop @enter:fade
  Title
  Icon
  New Badge @static     ← не тускнеет и не «прыгает» вместе с карточкой
```

### Поочерёдное появление (`@stagger`)

Повесь `@stagger` на контейнер — его дети появятся по очереди:

```txt
Items @stagger              ← дети без своего @enter получат fade, с шагом 0.06 с
Items @stagger:pop          ← другой эффект
Items @stagger:0.1          ← другой шаг
Items @stagger:slide-up @stagger:0.1
```

Если у ребёнка уже есть свой `@enter`, используется он, а `@stagger` только добавляет задержку. Дети с `@static` пропускаются.

Порядок: в обычном контейнере — **сверху вниз по панели слоёв** (первым появляется верхний слой); в контейнере с Auto Layout — в порядке раскладки (первым — первый элемент списка на экране). Задержка действует только на **прямых детей** контейнера. У детей с `@leave` задерживается только появление (и при монтировании, и при повторном показе через `visible`), а уход стартует сразу у всех.

> Элементы только с `@enter` (без hover/press) больше не получают `Active = true` и пустой обработчик `GuiState` — они не перехватывают клики.

### Анимация ухода (`@leave`)

`@enter:*` проигрывается один раз — когда элемент появляется. `@leave:*` — это парная анимация выхода: когда элемент должен скрыться по интеракции (переключение таба `@panel` или таргет `@show`/`@hide`/`@toggle`) или игровой код прячет экран через проп `visible` (см. ниже), плагин **доигрывает уход** (fade/pop) и только потом прячет, вместо резкого `Visible = false`. Под капотом — presence-пружина, которая держит элемент видимым, пока идёт анимация; повторный показ тоже анимируется.

```txt
Weapons Panel @panel:weapons @enter:fade @leave:fade
Reward Popup  @hidden:reward @enter:pop  @leave:shrink
```

- Вход и выход независимы — `@enter:pop @leave:fade` нормально.
- `@leave:fade` выцветает слой **вместе с содержимым** (см. «Анимация родителя и `@static`»); `@leave:pop` / `shrink` / `grow` масштабируют всё поддерево через `UIScale`; `@leave:slide-*` / `spin` уезжают/улетают с исчезновением.
- Кнопка с `@leave` сохраняет hover/press/tint — уход забирает себе только прозрачность, `Visible` и движение.
- Нужен `Animations -> Provider -> Ripple`; при выключенных анимациях скрытие остаётся мгновенным.

#### Скрыть весь экран из игрового кода (проп `visible`)

Каждый слой с `@leave` также следит за пропом компонента **`visible`** — так игровой код может проиграть все уходы разом (например, HUD исчезает, когда игрок встаёт из-за стола). Vide: передайте источник (`HudView({ visible = present })`); React: булево значение (`visible = false`). По умолчанию экран показан, старый код продолжает работать. На таргете таба/`@show` должны быть истинны оба условия.

Чтобы удалить экран **после** ухода, используйте `show` из Vide: его компонент получает источник `present` и может вернуть задержку удаления. `VideUtil.EXIT_DURATION` — сколько длится уход (после обновления плагина пересохраните `VideUtil.luau`):

```lua
local VideUtil = require("@shared/utils/VideUtil")

local function HudLayer(data: () -> Data, present: () -> boolean)
    local view = HudView({ visible = present })
    -- … привязка данных к view …
    return view, VideUtil.EXIT_DURATION
end

vide.show(data, HudLayer)
```

Слои только с `@enter` (без `@leave`) не уходят анимацией — они остаются до удаления экрана.

### Принудительный AnchorPoint

Если слой лежит внутри **Auto Layout**, Figma прячет секцию `Constraints`, и плагин не сможет прочитать твоё желаемое выравнивание. Используй тег `@anchor:<позиция>` прямо в имени слоя:

```txt
Button / Play @hover:grow @press:shrink @anchor:center
Panel @anchor:center
Card @anchor:tl
```

Поддерживаются 9 позиций:

| Тег | AnchorPoint |
| --- | --- |
| `@anchor:center` / `@anchor:c` | `(0.5, 0.5)` |
| `@anchor:tl` | `(0, 0)` |
| `@anchor:t` / `@anchor:tc` | `(0.5, 0)` |
| `@anchor:tr` | `(1, 0)` |
| `@anchor:l` | `(0, 0.5)` |
| `@anchor:r` | `(1, 0.5)` |
| `@anchor:bl` | `(0, 1)` |
| `@anchor:b` / `@anchor:bc` | `(0.5, 1)` |
| `@anchor:br` | `(1, 1)` |

Этот тег **перебивает** и Figma constraints, и авто-центр для анимированных. Используй если нужен нестандартный якорь (например анимация раскрытия из угла).

### Pressed-стейты: свой вид при нажатии

Если хочешь, чтобы у кнопки был отдельный «нажатый» вид, нарисуй его вторым слоем **в том же месте** поверх обычного и повесь на него тег `@pressed`. Пока кнопку держат — показывается этот слой, отпустили — обычный.

```txt
HUD
  SprintButton
  SprintButtonPressed @pressed
```

Кнопку-драйвер плагин находит сам, в таком порядке:

1. **родитель**, если `@pressed`-слой вложен внутрь кнопки;
2. **сосед с тем же базовым именем** — `SprintButtonPressed` цепляется к `SprintButton` (хвост `Pressed` / `Down` / `Held` / `Active` / `Selected` отбрасывается, чтобы найти базу);
3. **ближайшая кнопка-сосед**.

Тип перехода задаётся модификатором:

```txt
SprintButtonPressed @pressed           -- мгновенно через Visible (по умолчанию)
SprintButtonPressed @pressed:instant   -- мгновенно (явно)
SprintButtonPressed @pressed:smooth    -- плавный кросс-фейд через Ripple-spring
```

Важное:

- Это **настоящий свап**: пока кнопку держат, база **полностью прячется**, а показывается оверлей — в любой момент виден ровно один слой, в т.ч. для **прозрачных/полупрозрачных** кнопок. Базу не скрывают через `Visible` (иначе потеряется нажатие и будет моргать) — она остаётся активной.
- **Кнопки-контейнеры работают**: если база — обычный `Frame` с детьми (иконка, кольцо-обводка, лейбл…), она рендерится как `CanvasGroup`, и его `GroupTransparency` прячет всё поддерево разом, оставаясь нажимаемым. (Если база сама `TextButton`/`ImageButton` с отдельными видимыми детьми — её сгруппировать нельзя, делай такие одним слоем.) Pressed-слой держи **выше** базового по z-порядку.
- Свап вешается на `GuiState` кнопки и **сливается в один обработчик** с её hover/press-анимацией, так что нормально работает вместе с `@hover` / `@press` и автоанимацией.
- Тег включается пер-слой — больше ничего в макете не трогается. Непарный `@pressed` уйдёт в Warnings и останется обычным слоем.
- `:smooth` требует включённого Ripple; при `Animations -> Provider -> None` он сам падает до instant.

Для Vide плагин генерирует `UIScale` и Ripple spring через Vide bindings:

```luau
local getScale, scaleSpring = useSpring(1, springConfig)

create "UIScale" {
    Scale = function()
        return getScale()
    end,
}
```

Для hover/press используется `GuiState`.

Для React Luau плагин генерирует `React.useBinding`, `React.useEffect`, `React.Change.GuiState` и `UIScale`. То есть анимации остаются реактивными, но уже в ReactRoblox-стиле.

## 12. Wally-пакеты для Luau UI

Сгенерированный код по умолчанию ожидает Wally-алиасы здесь:

```luau
@pkg/Vide
@pkg/React
@pkg/ReactRoblox
@pkg/Ripple
@pkg/VideRipple
```

Если у тебя другая структура, поменяй поля в плагине:

- `Vide require path`
- `React Luau require path`
- `ReactRoblox require path`
- `Ripple require path`
- `Vide Ripple require path`

Например:

```txt
game.ReplicatedStorage.Shared.Packages.Ripple
game.ReplicatedStorage.Shared.Packages.VideRipple
```

Для React Luau экспорта `VideRipple` не нужен, но `Ripple` нужен, если включены анимации.

## 13. Картинки и ассеты

Image fills, icons и vector layers станут `ImageLabel` или `ImageButton`.

В коде появится:

```luau
local ASSETS = {
    ["icon_sword"] = "rbxassetid://0",
}
```

Что делать:

1. Экспортируй картинку из Figma как PNG.
2. Загрузи ее в Roblox.
3. Получи asset id.
4. Замени `rbxassetid://0` на настоящий id.

Пример:

```luau
local ASSETS = {
    ["icon_sword"] = "rbxassetid://1234567890",
}
```

В плагине есть вкладка `Assets` и кнопка `Download assets.json`.

## 14. Полный пример Figma-структуры

```txt
Screen / Inventory
  Background
  Panel @enter:pop
    Header
      Title @enter:fade
      IconButton / Close @hover:grow @press:shrink
    Tabs
      Button / Weapons
        Label
      Button / Armor
        Label
      Button / Pets
        Label
    Scroll / ItemGrid
      Card / Sword @hover:grow
        Icon / Sword
        Name
        Rarity
        Button / Equip
          Label
      Card / Shield @hover:grow
        Icon / Shield
        Name
        Rarity
        Button / Equip
          Label
```

Рекомендуемые настройки плагина:

```txt
Sizing:
  Mode: Percent scale
  Root: Fill parent
  Use Figma anchors: on

Constraints & text:
  Aspect ratio: Images only
  UISizeConstraint: off
  TextScaled: on
  Min text: 9
  Max scale: 1.15

Layout:
  UIListLayout: on
  UIPadding: on
  UIGradient: on

Animations:
  Provider: Ripple
  Animate buttons: on
  Use @hover tags: on
```

## 15. Interaction tags: вкладки, модалки, toggles

Для более сложного UI добавляй interaction tags прямо в названия Figma-слоев. Плагин уберет эти теги из Roblox `Name`, но использует их для генерации client-side state.

### Вкладки

Ставь `@tab:<id>` на кнопки вкладок и `@panel:<id>` на панели контента.

```txt
Shop Window
  Tabs
    Button / Weapons @tab:weapons @default
    Button / Armor @tab:armor
    Button / Pets @tab:pets
  Content
    Weapons Panel @panel:weapons
    Armor Panel @panel:armor
    Pets Panel @panel:pets
```

Сгенерированный код создаст state выбранной вкладки. Нажатие на `Button / Armor` покажет `Armor Panel` и скроет остальные панели вкладок.

Если нужно несколько независимых tab-групп, добавь имя группы:

```txt
Button / Daily @tab:shop:daily
Button / Premium @tab:shop:premium
Daily Panel @panel:shop:daily
Premium Panel @panel:shop:premium
```

### Open, Close, Toggle

Это удобно для модалок, dropdown, sidebars, inventory panels и settings windows.

```txt
HUD
  Button / Settings @show:settings
  Button / Inventory @toggle:inventory
  Settings Modal @hidden:settings
    Button / Close @hide:settings
  Inventory Panel @visible:inventory:false
```

Теги:

- `@show:name` показывает target.
- `@hide:name` скрывает target.
- `@toggle:name` переключает target.
- `@hidden:name` делает target скрытым по умолчанию.
- `@visible:name:false` тоже делает target скрытым по умолчанию.
- `@visible:name:true` делает target видимым по умолчанию.

Любой слой с `@tab`, `@show`, `@hide` или `@toggle` автоматически становится Roblox button.

## 16. Кастомный дизайн скролла

Используй `@scroll:x`, `@scroll:y` или `@scroll:xy`, чтобы явно выбрать направление скролла.

```txt
Scroll / Items @scroll:y
Scroll / Categories @scroll:x
Scroll / FreePan @scroll:xy
```

Для простых настроек стандартного Roblox scrollbar:

```txt
Scroll / Items @scroll:y @scrollbar:hidden
Scroll / Items @scroll:y @scrollbar:thin
Scroll / Items @scroll:y @scrollthickness:10
```

Для полностью кастомного визуального scrollbar нарисуй track и thumb прямо в Figma как детей scroll frame:

```txt
Scroll / Items @scroll:y
  Item List
    Card / Sword
    Card / Shield
  Scrollbar Track @scrollbar:y
    Scrollbar Thumb @scrollthumb
```

Правила:

- `@scrollbar:y` помечает vertical custom scrollbar track.
- `@scrollbar:x` помечает horizontal custom scrollbar track.
- `@scrollthumb` помечает двигающийся thumb.
- Если `@scrollthumb` нет, первым thumb считается первый child внутри track.
- Сгенерированный код скрывает стандартный Roblox scrollbar и синхронизирует твой custom thumb с реальным `ScrollingFrame`.

Для horizontal:

```txt
Scroll / Categories @scroll:x
  Category Buttons
  Scrollbar Track @scrollbar:x
    Scrollbar Thumb @scrollthumb
```

## 17. Частые проблемы

### Ошибка манифеста про `containsWidget`

`Manifest error: Expected "manifest.containsWidget" to have type true but got undefined instead` значит, что манифест импортировали через меню **Widgets**. Поле `containsWidget` бывает только у виджетов, а это плагин. Импортируй через `Plugins -> Development -> Import plugin from manifest...`.

### Плагин экспортирует не то

Проверь, что ты выделил root Frame, например `Screen / MainMenu`, а не отдельный текст или кнопку.

### Кнопка стала Frame, а не TextButton

Добавь в название `Button`, `Btn`, `CTA`, `Click` или `Press` — отдельным словом или последним словом в camelCase.

```txt
Button / Play
LeaveButton
PlayBtn
```

### `attempt to call a nil value (useClock / idleWave)` или углы стали одинаковыми

Обнови `VideUtil.luau`: после Vide-экспорта он лежит во вкладке **VideUtil** (кнопка `VideUtil.luau` внизу). Сохрани его по пути из `VideUtil (shared helpers)` (по умолчанию `src/shared/utils/VideUtil.luau`). Новый файл обратно совместим со старыми экранами; в нём появились `useClock`/`idleWave`, задержка в `startAnimation` и масштабирование разных радиусов углов.

### Список неправильно расположен

Включи Auto Layout на родительском Frame в Figma.

### Картинка пустая в Roblox

Замени `rbxassetid://0` на настоящий Roblox asset id.

### Анимации не работают

Проверь, что в Roblox есть пакеты:

```luau
@pkg/Ripple
@pkg/VideRipple
```

Если они лежат в другом месте, поменяй require paths в плагине.

Для React Luau экспорта проверь:

```luau
@pkg/React
@pkg/ReactRoblox
@pkg/Ripple
```

### `@pressed`-слой не появляется или не привязался

Проверь предупреждение в `Warnings` — если там «no paired button nearby», значит плагин не нашёл кнопку рядом. Решения: положи `@pressed`-слой внутрь кнопки, либо назови его как базовую кнопку с хвостом `Pressed` (`SprintButton` → `SprintButtonPressed`), либо держи рядом хотя бы одну ноду-кнопку. Сам `@pressed`-слой должен быть `Frame`/`Image`, не отдельной кнопкой.

### Story не видна в сторибуке

Проверь, что ModuleScript называется с `.story` в имени:

```txt
App.story
```

Если используешь Rojo или файловую структуру, файл обычно называется:

```txt
App.story.luau
```

Story-файл самодостаточный — он не требует основного UI-модуля рядом. Если preview всё равно пустой, проверь что в настройках включено `Generate .story.luau (Flipbook)` и что story-файл попал в дерево, которое сканирует твой сторибук (Flipbook/Storyteller/Hoarcekat).

### UI слишком растягивается

Попробуй:

- включить `UISizeConstraint`;
- поставить `Aspect ratio: Images only`;
- проверить Figma constraints;
- использовать `Root frame: Fill parent`.

## 18. Лучший рабочий процесс

1. Сделай простой экран в Figma.
2. Проверь структуру слоев.
3. Выдели root Frame.
4. Экспортируй через плагин.
5. Вставь `.luau` в Roblox проект.
6. Синкни ассеты через Asphalt или замени asset ids вручную.
7. Проверь UI в Roblox Studio.
8. Только после этого добавляй сложные эффекты и анимации.

Так ты быстро поймешь, какие Figma-паттерны хорошо конвертируются, а какие лучше делать вручную в Roblox.

## 19. Asphalt Assets Pipeline

Используй Asphalt, когда хочешь, чтобы плагин экспортировал картинки и иконки из Figma в PNG, а Roblox asset ids дальше велись через нормальный файловый пайплайн проекта.

В плагине поставь:

```txt
Assets:
  Provider: Asphalt
  Export PNG files: on
  Creator: User или Group
  Creator id: твой Roblox user/group id
  PNG folder: assets
  Codegen output: src/shared/assets
  Assets require path: @shared/assets
  Codegen style: Flat
  Strip ext: on
  Content ids: on
  Alpha bleed: on
```

После `Export selected` скачай:

```txt
App.luau
App.story.luau
asphalt.toml
PNG files
```

Разложи файлы примерно так:

```txt
project-root/
  asphalt.toml
  assets/
    icon_sword.png
    avatar.png
  src/
    assets/
      init.luau
    ui/
      App.luau
      App.story.luau
```

`init.luau` в `src/shared/assets` создает сам Asphalt после синка. Сгенерированный UI будет ожидать:

```luau
local ASSETS = require("@shared/assets")
```

Если твой Rojo/project mapping кладет `src/shared/assets` в другое место, поменяй `Assets require path` в плагине перед экспортом.

Сначала запусти локальную проверку:

```bash
asphalt sync --target studio
```

Когда все выглядит правильно в Roblox Studio, запускай upload:

```bash
asphalt sync
```

Не забудь поменять `[creator].id` в `asphalt.toml` с `0` на id своего Roblox пользователя или группы.
Для cloud upload также нужен Asphalt API key с Roblox asset read/write permissions.
