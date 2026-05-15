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
2. Перейди в `Plugins -> Development -> Import plugin from manifest...`.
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
local vide = require(game.ReplicatedStorage.Packages.Vide)
local create = vide.create
```

Выбирай `React Luau`, если проект использует React Luau / ReactRoblox. Тогда плагин сгенерирует:

```luau
local React = require(game.ReplicatedStorage.Packages.React)
local ReactRoblox = require(game.ReplicatedStorage.Packages.ReactRoblox)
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
local React = require(game.ReplicatedStorage.Packages.React)
local GeneratedUi = require(path.to.GeneratedUi)

return React.createElement(GeneratedUi.Component)
```

Если пакеты лежат не в `ReplicatedStorage.Packages`, поменяй поля:

```txt
Vide require path
React Luau require path
ReactRoblox require path
```

## 5. UI Labs Story preview

В секции `Framework` включи:

```txt
UI Labs story: on
```

После экспорта плагин создаст второй файл:

```txt
App.story.luau
```

Положи его рядом с основным UI-модулем:

```txt
App.luau
App.story.luau
```

По умолчанию story-файл делает:

```luau
local GeneratedUi = require(script.Parent.App)
```

Если у тебя другая структура папок, поменяй поле:

```txt
Story require path
```

Примеры:

```txt
script.Parent.MainMenu
script.Parent.Parent.Components.Inventory
game.ReplicatedStorage.UI.Generated.Shop
```

UI Labs ищет ModuleScript с `.story` в имени. После добавления файла в Roblox Studio открой UI Labs, найди story в списке и запусти preview.

Story использует `storyMode = true`, поэтому preview работает даже если основной экспорт включает `ScreenGui`. Внутри UI Labs компонент будет обернут во Frame размером `UDim2.fromScale(1, 1)`.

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

Обычные Frames станут `Frame`, Text станет `TextLabel`, картинки и векторы станут `ImageLabel`.

## 7. Адаптивность

В плагине есть секция `Sizing`.

Рекомендуемые настройки:

```txt
Sizing: Percent scale
Root frame: Fill parent
Use Figma anchors: on
```

Что это значит:

- `Percent scale` генерирует `UDim2.fromScale(...)`.
- `Pixel offset` генерирует `UDim2.fromOffset(...)`.
- `Fill parent` делает root frame размером `UDim2.fromScale(1, 1)`.
- `Use Figma anchors` пытается сохранить Figma constraints как Roblox `AnchorPoint`.

Для большинства игровых UI лучше начинать с `Percent scale`.

## 8. Constraints

В секции `Constraints & text` можно включить:

- `UIAspectRatioConstraint`
- `UISizeConstraint`
- min/max scale

Рекомендуемые настройки:

```txt
Aspect ratio: Images only
UISizeConstraint: off
```

`Images only` хорошо подходит для иконок, аватаров и предметов, чтобы они не растягивались. `All nodes` может быть полезно для карточек и квадратных кнопок, но иногда делает layout слишком жестким.

`UISizeConstraint` включай, если UI слишком сильно сжимается или растягивается на разных экранах.

## 9. Text

В той же секции `Constraints & text` для текста:

```txt
TextScaled: on
Min text: 9
Max scale: 1.15
```

Плагин генерирует:

```luau
TextScaled = true

create "UITextSizeConstraint" {
    MinTextSize = 9,
    MaxTextSize = ...
}
```

Это помогает тексту оставаться читаемым на разных экранах.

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

## 11. Анимации

В секции `Animations` выбери:

```txt
Provider: Ripple
Animate buttons: on
Use @hover tags: on
```

Кнопки будут анимироваться автоматически. Для ручного контроля добавляй теги в названия слоев:

```txt
Button / Play @hover:grow @press:shrink
Panel @enter:pop
Title @enter:fade
Icon / Gem @animate
```

Поддерживаемые теги:

- `@hover:grow`
- `@hover:shrink`
- `@press:grow`
- `@press:shrink`
- `@enter:pop`
- `@enter:fade`
- `@animate`

`@animate` означает стандартную анимацию: hover grow + press shrink.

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
game.ReplicatedStorage.Packages.Vide
game.ReplicatedStorage.Packages.React
game.ReplicatedStorage.Packages.ReactRoblox
game.ReplicatedStorage.Packages.Ripple
game.ReplicatedStorage.Packages.VideRipple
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

### Плагин экспортирует не то

Проверь, что ты выделил root Frame, например `Screen / MainMenu`, а не отдельный текст или кнопку.

### Кнопка стала Frame, а не TextButton

Добавь в название `Button`, `Btn`, `CTA`, `Click` или `Press`.

```txt
Button / Play
```

### Список неправильно расположен

Включи Auto Layout на родительском Frame в Figma.

### Картинка пустая в Roblox

Замени `rbxassetid://0` на настоящий Roblox asset id.

### Анимации не работают

Проверь, что в Roblox есть пакеты:

```luau
game.ReplicatedStorage.Packages.Ripple
game.ReplicatedStorage.Packages.VideRipple
```

Если они лежат в другом месте, поменяй require paths в плагине.

Для React Luau экспорта проверь:

```luau
game.ReplicatedStorage.Packages.React
game.ReplicatedStorage.Packages.ReactRoblox
game.ReplicatedStorage.Packages.Ripple
```

### UI Labs story не видна

Проверь, что ModuleScript называется с `.story` в имени:

```txt
App.story
```

Если используешь Rojo или файловую структуру, файл обычно называется:

```txt
App.story.luau
```

Проверь также, что `Story require path` указывает на основной UI-модуль, а не на сам story-файл.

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
  Codegen output: src/assets
  Assets require path: game.ReplicatedStorage.Assets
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

`init.luau` в `src/assets` создает сам Asphalt после синка. Сгенерированный UI будет ожидать:

```luau
local ASSETS = require(game.ReplicatedStorage.Assets)
```

Если твой Rojo/project mapping кладет `src/assets` в другое место, поменяй `Assets require path` в плагине перед экспортом.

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
