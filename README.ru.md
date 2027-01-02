<div align="center">
  <img src="https://raw.githubusercontent.com/anidzen-labs/Design-assets/main/anidzen/TRANSPARENT_WHITE_RING.png" height="144px" alt="Anidzen Labs">
  <h1>
    @anidzen/nuxt-auth
  </h1>
</div>

<div align="center">

  <a href="https://github.com/anidzen-labs/nuxt-auth/actions/workflows/ci.yml">
    <img src="https://github.com/anidzen-labs/nuxt-auth/actions/workflows/ci.yml/badge.svg" alt="CI/CD"/>
  </a>
  <img src="https://img.shields.io/badge/Nuxt-4.2+-00DC82?style=flat-square&logo=nuxtdotjs&logoColor=white" alt="Nuxt 4.2+"/>
  <img src="https://img.shields.io/badge/License-AGPL--3.0-lightgrey?style=flat-square" alt="License"/>

</div>

<div align="center">
  <b>Токен бэкенда остаётся на сервере, браузер получает куку, которую не может прочитать.</b><br/>
  Nuxt-модуль для сессионной авторизации поверх бэкенда, выдающего токены: вход, выход, текущий пользователь и защита страниц.
</div>

<div align="center">
  <a href="README.md">🇬🇧 English</a> · 🇷🇺 Русский · <a href="README.hy.md">🇦🇲 Հայերեն</a>
</div>

---

## Содержание

- [Возможности](#возможности)
- [Зачем это нужно](#зачем-это-нужно)
- [Установка](#установка)
- [Настройка](#настройка)
- [Страницы](#страницы)
- [Серверные роуты и хуки](#серверные-роуты-и-хуки)
- [Ошибки](#ошибки)
- [Что модуль сознательно не делает](#что-модуль-сознательно-не-делает)
- [Разработка](#разработка)

---

## Возможности

- Поднимает `POST /api/auth/login`, `POST /api/auth/logout` и `GET /api/auth/me` поверх бэкенда, который отвечает на вход токеном. Пути, методы и адреса на стороне бэкенда задаются настройками.
- Держит токен в куке `httpOnly` с `SameSite=Lax` и сроком жизни, который выдал бэкенд. Скрипт на странице её не прочитает, в клиентский бандл о ней не попадает ничего.
- JWT и refresh-токены: срок из `expires_in` или `exp`, refresh-токен в своей куке `httpOnly`, обновление на сервере до истечения или один раз после `401`, ротация и одно общее обновление на параллельные запросы.
- Подставляет токен во все остальные запросы приложения к этому бэкенду через хук `bff:request` из `@anidzen/nuxt-bff`. Страница запрашивает `/api/orders/` и получает авторизованный ответ, не зная про токены.
- Читает токен, срок жизни и пользователя из ответа на вход по JSON-указателю, поэтому `{ token, expires_at, seller }` и `{ data: { access } }` отличаются одной строкой настройки.
- Отдаёт `4xx` бэкенда как есть, чтобы форма входа показала ошибки по полям, и заменяет любое тело `5xx` на `502`, который можно показать неавторизованному посетителю.
- Гасит куку, когда бэкенд отверг токен, оставляет её, когда бэкенд просто недоступен, и различает эти случаи для страниц флагом `degraded`.
- `useAuth()` с `user`, `loggedIn`, `ready`, `degraded`, `login`, `logout` и запросом сессии, который выполняется один раз на запрос, сколько бы гардов его ни попросило.
- Роут-мидлвары `auth` и `guest` либо один глобальный гард, из которого страница выходит через `definePageMeta({ auth: false })`.
- Редиректы запоминают страницу, куда человек шёл, а обратно пускают только по внутреннему пути.
- Свои эндпоинты приложения, например смена пароля с переизданием токена, описываются тремя строками настройки и не требуют кода.
- Nitro-хуки `auth:request`, `auth:session` и `auth:error`, плюс `auth:error` на Nuxt-приложении.
- Работает и без `@anidzen/nuxt-bff` через драйвер `fetch`, адрес бэкенда задаётся на окружение через `NUXT_AUTH_UPSTREAM_BASE_URL`.

## Зачем это нужно

В двух приложениях одной группы лежали одни и те же три серверных роута, один и тот же
composable сессии и один и тот же помощник по куке, скопированные файл в файл. Копии уже
разошлись: одна гасила куку при `401` от `me`, вторая нет; одна отличала недоступный бэкенд от
мёртвой сессии, вторая разлогинивала человека при любом сбое. Имя куки у обеих было одинаковым,
а на `localhost` это одна кука: куки делятся по хосту и не учитывают порт. Вход в панель
выкидывал из кабинета.

Сложное здесь не то, что выглядит сложным. Где лежит токен, чем `401` отличается от `502`, что
из тела ошибки `5xx` бэкенда можно показать анонимному посетителю и сколько раз вызовется `me`,
когда два гарда и лейаут спрашивают сессию одновременно. Модуль состоит из этих решений,
принятых один раз.

## Установка

```bash
pnpm add @anidzen/nuxt-auth
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@anidzen/nuxt-bff', '@anidzen/nuxt-auth'],
  auth: {
    session: {
      cookie: { name: 'acme_cabinet_session' },
      pointers: { user: '/seller' },
    },
  },
})
```

У `session.cookie.name` намеренно нет значения по умолчанию. Два приложения на одном хосте
делят куки, порт при этом не учитывается, поэтому общее имя по умолчанию заставило бы панель и
кабинет выкидывать друг друга и в разработке, и на одном домене в продакшене.

С такой настройкой `POST /api/auth/login` отправляет тело в `POST <бэкенд>/auth/login/`,
кладёт `token` из ответа в куку и отдаёт странице объект `seller`. `GET /api/auth/me` посылает
токен обратно в заголовке `Authorization: Bearer <token>` и отвечает тем, что бэкенд сейчас
считает пользователем.

## Настройка

Вариант побольше: бэкенд вызывается напрямую, добавлены два своих эндпоинта.

```ts
export default defineNuxtConfig({
  modules: ['@anidzen/nuxt-auth'],
  auth: {
    basePath: '/api/auth',
    upstream: {
      driver: 'fetch',
      baseURL: '', // NUXT_AUTH_UPSTREAM_BASE_URL
      prefix: '/api/v1/panel/auth',
    },
    session: {
      cookie: { name: '__Host-panel_session', sameSite: 'strict', maxAge: 60 * 60 * 12 },
      pointers: { token: '/token', expiresAt: '/expires_at', user: '/admin' },
    },
    endpoints: {
      'password': { path: '/password/', token: 'set' },
      'logout-all': { path: '/logout-all/', token: 'clear' },
    },
    pages: { login: '/login', home: '/' },
    middleware: { global: true },
  },
})
```

### Настройки модуля

| Настройка | По умолчанию | Примечание |
|---|---|---|
| `basePath` | `'/api/auth'` | Где эндпоинты появляются в приложении. |
| `upstream` | см. ниже | Как модуль ходит в бэкенд. |
| `session` | см. ниже | Кука, заголовок и указатели. |
| `endpoints` | `login`, `logout`, `me` | Запись эндпоинтов. Любое другое имя добавляет свой, `false` убирает. |
| `pages.login` | `'/login'` | Куда гард отправляет посетителя без сессии. |
| `pages.home` | `'/'` | Куда уходит авторизованный посетитель вместо страницы входа. |
| `middleware.global` | `false` | Защищать все страницы, а отдельную выпускать через `definePageMeta`. |
| `middleware.name` | `'auth'` | Имя мидлвары «нужна сессия». |
| `middleware.guestName` | `'guest'` | Имя мидлвары «сессии быть не должно». |
| `errors.upstream` | `'envelope'` | Во что превращается `4xx` бэкенда, см. [Ошибки](#ошибки). |
| `client` | `{ loadStrategy: 'lazy', localize: true, redirectQuery: 'redirect' }` | `false` оставляет только эндпоинты, без composable, плагина и гардов. |

`client.loadStrategy: 'ssr'` запрашивает сессию прямо во время рендера, это нужно лейауту,
который показывает текущего пользователя на публичной странице. `localize` прогоняет редиректы
через `$localePath`, когда его предоставляет `@nuxtjs/i18n`.

### Настройки бэкенда

| Настройка | По умолчанию | Примечание |
|---|---|---|
| `driver` | `bff`, если установлен `@anidzen/nuxt-bff`, иначе `fetch` | `bff` идёт через прокси, `fetch` вызывает `baseURL` напрямую. |
| `name` | `''` | Какой upstream BFF использовать. Пусто, если он один. |
| `baseURL` | `''` | Только для драйвера `fetch`. Абсолютный `http(s)`-адрес. |
| `prefix` | `'/auth'` | Ставится перед путём каждого эндпоинта. С драйвером `bff` свой префикс BFF идёт перед этим. |
| `timeout` | `15000` | Только для драйвера `fetch`, в мс. Драйвер `bff` берёт таймаут upstream. |
| `attach` | `true` | Ставить заголовок сессии на все остальные запросы приложения через BFF. |

### Настройки сессии

| Настройка | По умолчанию | Примечание |
|---|---|---|
| `cookie.name` | обязательна | Префиксы `__Host-` и `__Secure-` проверяются по правилам, которые применяют браузеры. |
| `cookie.path` | `'/'` | |
| `cookie.domain` | нет | |
| `cookie.sameSite` | `'lax'` | `'strict'` ломает возврат от внешнего провайдера входа, `'none'` требует `secure`. |
| `cookie.secure` | `'auto'` | `true` везде, кроме `nuxt dev`. |
| `cookie.maxAge` | нет | Верхняя граница в секундах для срока, который выдал бэкенд. |
| `cookie.partitioned` | `false` | Для куки, которая ставится внутри стороннего фрейма. |
| `header` | `'authorization'` | Заголовок, в котором токен уходит в бэкенд. |
| `scheme` | `'Bearer'` | `''` отправляет голый токен. |
| `pointers.token` | `'/token'` | Указатель RFC 6901 в ответ на вход. `''` означает, что ответ и есть токен. |
| `pointers.expiresAt` | `'/expires_at'` | Строка ISO, секунды или миллисекунды эпохи. `false` делает куку сессионной. |
| `pointers.user` | `'/user'` | Где в ответе на вход лежит пользователь. |
| `pointers.expiresIn` | `'/expires_in'` | Секунды от текущего момента, как `expires_in` в OAuth 2. |
| `jwt` | `true` | Брать `exp` из JWT, когда в ответе нет срока. |
| `refresh` | `false` | `true` или объект: хранить refresh-токен и обновлять на сервере, см. ниже. |

Кука всегда `httpOnly`, и это не настройка. Токен, который читает JavaScript страницы, читает
любой скрипт на странице, а ровно от этого модуль и существует.

### JWT и refresh-токены

Бэкенду, который отвечает в форме OAuth 2, `{ access_token, refresh_token, expires_in }`,
хватает трёх строк:

```ts
session: {
  cookie: { name: 'desk_session' },
  pointers: { token: '/access_token' },
  refresh: true,
},
```

- Access-токен ложится в куку сессии со сроком из `expires_in`, а если в ответе срока нет, из
  `exp` самого JWT. Claim читается, но не проверяется: подпись проверяет бэкенд на каждом запросе.
- Refresh-токен ложится в свою куку `httpOnly`, `desk_session_refresh`, на 30 дней или до `exp`
  refresh-токена. Страница не видит ни одного из них.
- Перед любым запросом к бэкенду, через BFF или через эндпоинты модуля, access-токен, которого
  нет или который истекает в ближайшие `leeway` секунд, обновляется на сервере. Новый
  refresh-токен после ротации заменяет старый.
- Параллельные запросы с одним refresh-токеном делят одно обновление, а его результат 10 секунд
  отдаётся запросам, которые ушли из браузера до прихода новых кук. Бэкенд, который ловит
  повторное использование старого токена, такого от приложения не увидит.
- `401` от эндпоинта обновляет токен один раз и повторяет вызов. Отказ в обновлении завершает
  сессию и стирает обе куки, недоступный бэкенд их оставляет, следующий запрос попробует снова.
- Выход отправляет refresh-токен в теле, чтобы бэкенд отозвал его вместе с сессией.

| Настройка | По умолчанию | Заметки |
|---|---|---|
| `refresh.path` | `'/refresh/'` | Путь под `upstream.prefix`. |
| `refresh.method` | `'POST'` | |
| `refresh.pointer` | `'/refresh_token'` | Где refresh-токен в ответах на вход и обновление. |
| `refresh.field` | `'refresh_token'` | Поле тела, в котором уходит refresh-токен. |
| `refresh.leeway` | `60` | За сколько секунд до истечения обновлять access-токен. |
| `refresh.logout` | `true` | Отправлять refresh-токен при выходе. |
| `refresh.cookie.name` | имя сессии + `_refresh` | |
| `refresh.cookie.maxAge` | 30 дней | Срок, когда refresh-токен не JWT. |

Обновления общие в пределах одного процесса сервера. Несколько экземпляров за балансировщиком
обновляют каждый сам, это безопасно с бэкендом, который даёт короткий запас времени старому
токену после ротации, или с липкими сессиями.

`getFreshAuthToken(event)` отдаёт серверному роуту обновлённый токен; `setAuthToken(event, token,
expiresAt, refreshToken)` пишет обе куки из токенов, которые приложение получило само.

### Настройки эндпоинта

Эндпоинт состоит из четырёх решений: нужна ли ему кука, что его ответ делает с кукой, где в
ответе пользователь и может ли сбой бэкенда его остановить.

| Настройка | По умолчанию | Примечание |
|---|---|---|
| `path` | `/<имя>/` | Путь внутри `upstream.prefix`. Строка вместо объекта задаёт именно его. |
| `method` | `POST` | Метод запроса в бэкенд. |
| `route` | `<basePath>/<имя>` | Роут, на котором отвечает приложение. |
| `routeMethod` | `method` | Метод этого роута. |
| `session` | `required` | `optional` отправляет токен, если он есть, `none` не отправляет никогда. |
| `token` | `none` | `set` пишет куку из ответа, `clear` её удаляет. |
| `user` | `none` | `pointer` читает `pointers.user`, `body` берёт весь ответ. |
| `body` | `true` для всего, кроме `GET` | Передавать тело запроса в бэкенд. |
| `query` | `false` | Передавать строку запроса в бэкенд. |
| `bestEffort` | `true`, когда `token` равен `clear` | Отвечать `204` и гасить куку даже при сбое бэкенда. |

`login`, `logout` и `me` уже описаны; имя, заданное в `endpoints`, накладывается поверх, поэтому
перенос входа на `/sign-in/` не требует заново объяснять, что такое вход. `me` убрать нельзя:
это единственный способ узнать, значит ли ещё что-нибудь кука, которую держит приложение.

Из-за `bestEffort` выход работает и при лежащем бэкенде. Отказ погасить куку из-за того, что не
прошёл вызов отзыва сессии, оставляет авторизованным человека, который просил обратного.

Эндпоинты отвечают с `Cache-Control: no-store` и не принимают тело больше 1 МиБ. `token: 'set'`
нельзя совмещать с `user: 'body'`: токен попал бы на страницу. Если продлить сессию не удалось,
ответ `502`, куки остаются. С драйвером `fetch` запись, отправленная чужим сайтом
(`Sec-Fetch-Site: cross-site`), получает `403`; с драйвером `bff` эту проверку делает `bff.origins`.

### Переменные окружения

Nitro отображает ключи `runtimeConfig` на переменные `NUXT_` в SNAKE_CASE, а модуль хранит свою
конфигурацию в `runtimeConfig.auth`. Переменная переопределяет только тот ключ, который есть в
собранной конфигурации, поэтому в примере выше `baseURL: ''` оставлен заглушкой.

```bash
NUXT_AUTH_UPSTREAM_BASE_URL=http://api.internal:8000
NUXT_AUTH_SESSION_COOKIE_DOMAIN=.example.com
```

## Страницы

`useAuth()` это сессия, общая для всех, кто спросит её в пределах одного запроса:

```vue
<script setup lang="ts">
const { user, loggedIn, degraded, logout } = useAuth()
</script>

<template>
  <p v-if="degraded">
    Сервис недоступен.
  </p>
  <button v-else-if="loggedIn" @click="logout({ redirect: true })">
    Выйти, {{ user?.email }}
  </button>
</template>
```

Тип пользователя описывается один раз, и его получают все вызовы `useAuth()` в приложении:

```ts
// app/types/auth.d.ts
declare module '#auth' {
  interface AuthTypes {
    user: {
      id: number
      email: string
      status: 'pending' | 'active' | 'suspended'
    }
  }
}
```

Странице входа нужна форма и больше ничего. `redirectTarget` это адрес, куда вернуться после
входа, уже проверенный: `redirect`, взятый из строки запроса как есть, открывает редирект на
чужой сайт, а страница входа как раз та, на которую такую ссылку и наводят.

```vue
<script setup lang="ts">
definePageMeta({ middleware: 'guest' })

const { login, redirectTarget } = useAuth()
const error = ref('')

async function submit(email: string, password: string) {
  try {
    const { step } = await login({ email, password })
    if (step) return askForTheCode(step)
    await navigateTo(redirectTarget.value)
  }
  catch (failure) {
    error.value = getAuthErrorCode(failure) === 'invalid_credentials' ? 'Неверная почта или пароль.' : 'Войти не удалось.'
  }
}
</script>
```

| Поле | Тип | Примечание |
|---|---|---|
| `user` | `Ref<AuthUser \| null>` | Общее состояние, заполняется запросом сессии. |
| `loggedIn` | `ComputedRef<boolean>` | |
| `ready` | `Ref<boolean>` | Спрашивал ли кто-нибудь сессию вообще. |
| `degraded` | `Ref<boolean>` | Бэкенд недоступен, поэтому ответ неизвестен. |
| `fetch()` | `Promise<AuthUser \| null>` | Запрашивает сессию. Параллельные вызовы делят один запрос. |
| `ensure()` | `Promise<AuthUser \| null>` | Запрашивает один раз, дальше отвечает из состояния. |
| `login(credentials, name?)` | `Promise<{ user, step }>` | Бэкенд, ответивший `202`, просит ещё шаг, второй фактор: в `step` его тело, сессия не откроется, пока эндпоинт с `token: 'set'` не вернёт токен. |
| `logout(options?)` | `Promise<void>` | `{ redirect: true }` ещё и уводит на страницу входа. |
| `call(name, options?)` | `Promise<T>` | Вызывает свой эндпоинт приложения по имени. |
| `redirectTarget` | `ComputedRef<string>` | Куда вернуться после входа. |
| `loginTo(to?)` | `RouteLocationRaw` | Роут входа с запомненным `to`. |
| `redirectToLogin(to?)` | `Promise<unknown>` | Забывает пользователя локально и уходит туда. |

`definePageMeta({ middleware: 'auth' })` защищает страницу, `'guest'` не пускает авторизованного
посетителя на страницу входа. При `middleware.global: true` защищены все страницы, а отдельная
выходит через `definePageMeta({ auth: false })` или просит гостевое правило через `auth: 'guest'`.

Гард, который видит выставленный `degraded`, никуда не редиректит. Форма входа ходит в тот же
бэкенд и тоже не сработает, поэтому страница показывает своё состояние ошибки.

Другой HTTP-клиент приложения тоже видит `401`, и сессия, о которой он знал, к этому моменту
мертва:

```ts
// app/plugins/api.ts
export default defineNuxtPlugin((nuxtApp) => {
  const { redirectToLogin } = useAuth()

  const api = $fetch.create({
    onResponseError({ response }) {
      if (response.status === 401) void redirectToLogin()
    },
  })

  return { provide: { api } }
})
```

Каждый неудачный вызов эндпоинтов модуля поднимает `auth:error` на Nuxt-приложении с именем
эндпоинта, статусом и кодом из конверта ошибки.

## Серверные роуты и хуки

Автоимпорты в `server/`: `getAuthToken(event)`, `requireAuthToken(event)`,
`getAuthHeaders(event)`, `setAuthToken(event, token, expiresAt?)`, `clearAuthToken(event)`,
`createAuthError(status, code, message?)` и помощники по ошибкам из раздела ниже. По имени: `import { setAuthToken } from '#auth-server'`.

```ts
// server/api/orders/export.get.ts
export default defineEventHandler(async (event) => {
  requireAuthToken(event)
  return bffFetch(event, '/orders/export/', { headers: getAuthHeaders(event) })
})
```

`getAuthHeaders` нужен только для запроса, который приложение собирает само так, что хук BFF его
не покрывает. С драйвером `bff` и `attach: true` сессию уже несут и каждый `bffFetch`, и каждый
проксированный запрос.

| Хук | Когда | Что можно менять |
|---|---|---|
| `auth:request` | перед запросом в бэкенд | `headers` |
| `auth:session` | после успешного ответа, в котором есть пользователь | `user` |
| `auth:error` | на каждую ошибку, о которой узнаёт браузер | ничего, только для отчётов |

В `auth:session` объект пользователя дополняют тем, чего бэкенд не знает, а `auth:error` видит
тело ответа бэкенда, которое браузер не увидит:

```ts
// server/plugins/auth.ts
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('auth:session', (ctx) => {
    ctx.user = { ...(ctx.user as object), tenant: getRequestHost(ctx.event) }
  })

  nitroApp.hooks.hook('auth:error', ({ endpoint, status, upstream }) => {
    console.warn(`auth ${endpoint.name} -> ${status}`, upstream)
  })
})
```

## Ошибки

Любой эндпоинт отвечает на сбой одной формой, потому что страница, которая это показывает, не
может знать, какая половина запроса сломалась:

```json
{ "error": { "code": "invalid_credentials", "message": "Неверная почта или пароль.", "details": { "email": ["Неизвестна."] } } }
```

`4xx` бэкенда, который уже выглядит так, проходит насквозь вместе со статусом: это бэкенд
говорит с тем, кто сделал запрос. Всё остальное это бэкенд, говорящий с сервером, и оно
заменяется.

Бэкенд со своим форматом ошибок ставит `errors: { upstream: 'passthrough' }`. Тогда любой `4xx`
с JSON-телом доходит до страницы ровно таким, каким его написал бэкенд. Это важно, когда в теле
есть не только сообщение: токен для второго шага входа, срок до повторной попытки. Собственные
ошибки модуля остаются в конверте, так что код с `auth_` по-прежнему их отличает, а `4xx` не в JSON
и любой `5xx` заменяются в обоих режимах. `code` в `auth:error` для пропущенного тела без
конверта равен `undefined`, тогда смотрите `upstream`.

`getAuthErrorCode(error)`, `isAuthError(error, code?)`, `isUnauthorized(error)` и
`AuthErrorCode` автоимпортируются на обеих сторонах.

| `error.code` | Статус | Когда |
|---|---|---|
| `auth_no_session` | 401 | в запросе не было куки сессии |
| `auth_unauthorized` | 401 | бэкенд отверг токен, кука погашена |
| `auth_request_failed` | статус бэкенда | `4xx` бэкенда, тело которого не конверт ошибки (в режиме `passthrough` любой `4xx` не в JSON) |
| `auth_invalid_response` | 502 | успешный вход, в котором нет токена по `pointers.token` |
| `auth_bad_gateway` | 502 | бэкенд ответил `5xx`, не уложился в таймаут или недоступен |
| `auth_not_configured` | 500 | у драйвера `fetch` нет `baseURL` в рантайме |

Префикс `auth_` есть у всех кодов модуля, чтобы страница отличала их от кодов бэкенда.

## Что модуль сознательно не делает

Не даёт HTTP-клиент остальному приложению. Запросы в бэкенд это работа
[`@anidzen/nuxt-bff`](https://github.com/anidzen-labs/nuxt-bff), а весь вклад этого модуля в
них равен одному заголовку, добавленному на сервере.

Не шифрует куку. В куке лежит одна непрозрачная строка, выданная бэкендом, так что шифрование
добавило бы ключ, который надо хранить, и ничего не защитило бы: укравший куку переиграет
запрос в любом случае. Снимок пользователя в неё не кладётся по той же причине, по какой из неё
не берётся срок жизни: продавец, заблокированный минуту назад, должен перестать быть
авторизованным, и знает об этом только бэкенд.

Не хеширует пароли, не обрабатывает OAuth-провайдеров. Модуль держит
сессию, которую выдал бэкенд; как бэкенд решает её выдавать, это его дело. Приложение, которое
получило токен другим путём, пишет куку через `setAuthToken(event, token, expiresAt)`.

Не выдаёт CSRF-токен. Кука объявлена `SameSite=Lax`, что убирает её из межсайтовых `POST`, и
модуль нигде, кроме куки, сессию не читает. Приложению, которому нужен `SameSite=None`, нужен и
собственный CSRF-токен.

## Разработка

```bash
pnpm install
pnpm run lint
pnpm run typecheck
pnpm run test        # unit, integration и e2e
pnpm run test:unit   # без сборки Nuxt
pnpm run test:e2e    # собирает tests/e2e/fixtures/basic
```

В `src/runtime/shared/` нет импортов Nuxt и h3, этот код покрыт `tests/unit/`.
`src/runtime/server/core/` это работа эндпоинтов на голом h3, транспорт передаётся драйвером,
поэтому `tests/integration/` прописывает ответы бэкенда вместо мока сети.
`src/runtime/server/nitro.ts`, обработчик и `src/runtime/app/` связывают всё это с Nitro и Nuxt;
`tests/e2e/` собирает Nuxt-приложение с модулем и проверяет куку, гарды, сессию во время SSR и
заголовок, который ставит Nitro-плагин.

---

<div align="center">
  <sub>© 2024 - 2026 Anidzen Labs. Innovation through simplicity.</sub><br/>
  <sub>Built by <a href="https://vahe-sargsyan.com/">w33bvGL</a></sub>
</div>
