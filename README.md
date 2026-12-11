# Axios iteration benchmark

Скрипт для Node.js 26 по очереди запускает один HTTP-запрос для набора разных моделей нейрости через
Axios 0.22.0. Каждый запрос выполняется заданное число раз, после чего для него
выводятся:

- суммарное количество успешных ответов (HTTP 2xx) среди всех повторов;
- минимальное, максимальное и среднее время среди всех повторов;
- время как успешных, так и неуспешных попыток.

Все повторы одного запроса запускаются последовательно — длительное время ожидания при большом количестве запросов и моделей.
Запросы к следующей модели начинаются только после завершения всех запросов к предыдущей модели.

## Запуск

### Через node как самостоятельный модуль

```bash
npm install
cp ./config/models.example.json ./config/models.json
cp ./config/request.example.json ./config/request.json
node benchmark.js 5 ./config/models.json ./config/request.json benchmark.log
```

* Первый аргумент — положительное число повторов `i` для каждой модели.
* Второй — необязательный путь к JSON-файлу моделей (по умолчанию `__dirname/config/models.json`).
* Третий — необязательный путь к JSON-файлу запроса (по умолчанию `__dirname/config/request.json`).
* Четвёртый — необязательный путь к LOG-файлу, куда будут записываться логи (по умолчанию `__dirname/benchmark.log`).

### Через пакетный менеджер

```bash
npm install
cp ./config/models.example.json ./config/models.json
cp ./config/request.example.json ./config/request.json
npm start
```

Полное соответствие аргументам из пункта "Через node как самостоятельный модуль"

### Использование как модуль

```javascript
const benchmark = require('./src/benchmark');

benchmark.start(5).then((resolve) => { /* Your code */ }, (reject) => { /* Your code */ });
```

Полное соответствие аргументам из пункта "Через node как самостоятельный модуль"

## Структура JSON

### Запрос

```json
{
  "method": "POST",
  "url": "https://openrouter.ai/api/v1/chat/completions",
  "headers": {
    "content-type": "application/json",
    "Authorization": "Bearer t-o-k-e-n" // Место для вашего токена
  },
  "data": {
    "model": "$insert_name", // Автоматически подменяется
    "temperature": 0.4,
    "tool_choice": "auto",
    "parallel_tool_calls": false,
    "reasoning": {
      "effort": "low" // Автоматически подменяется
    },
    "tools": [
      {
        "type": "function",
        "function": {
          "name": "superTool",
          "description": "Ваша прекрасная тулза с описанием действия",
          "strict": false,
          "parameters": {
            "type": "object",
            "properties": {}
          }
        }
      }
    ],
    "messages": [
      {
        "role": "system",
        "content": "Ваш большой и красивый промпт"
      },
      {
        "role": "user",
        "content": "Сообщение от пользователя"
      }
    ]
  }
}
```

В целом всё тело в `data` настраиваемо и соответствует OR API. Однако присутствие `data.model` и `data.reasoning.effort` обязательно даже с пустым значением.

### Модели

```json
[
  {
    "model": "openai/gpt-6-luna",
    "effort": "none"
  },
  {
    "model": "anthropic/claude-opus-5.5",
    "effort": "max"
  }
]
```

Должен быть массив объектов с полями `model` и `effort`. `model` — название модели,
`effort` — уровень reasoning у модели, допустимые значения: `'max', 'xhigh', 'high', 'medium', 'low', 'minimal', 'none', null`

## Логирование

Пример вывода 2 моделей по 1 запросу:

```text
[1970-01-01 0:00:00.000Z] [INFO] =============== ЗАПУСК ТЕСТА ===============
[1970-01-01 0:00:00.000Z] [INFO] Начало положено в четверг, 1 января 1970 г. в 0:00:00
[1970-01-01 0:00:00.000Z] [INFO] Модель google/gemini-4-hydrogen, запрос 1: старт!
[1970-01-01 0:00:00.000Z] [INFO] Запрос 1, итерация 1: {"success":true,"durationMs":3242.8301,"usage_info":{"prompt_tokens":14041,"completion_tokens":193,"total_tokens":14234,"cached_tokens":0,"cost":0.022509}}
[1970-01-01 0:00:00.000Z] [INFO] Модель google/gemini-4-hydrogen, запрос 1: успешно 1/1; время (мс): p50=3242.83, p95=3242.83, p99=3242.83, avg=3242.83
[1970-01-01 0:00:00.000Z] [INFO] Расход токенов (avg): входных=14041, выходных=193, кэшировано=0, всего=14234
[1970-01-01 0:00:00.000Z] [INFO] Затрачено $ на запрос (avg): чистый промпт=0.022509, где применимо кэширование=0
[1970-01-01 0:00:00.000Z] [INFO] Модель openai/gpt-oss-20b, запрос 2: старт!
[1970-01-01 0:00:00.000Z] [INFO] Запрос 2, итерация 1: {"success":true,"durationMs":1611.1627,"usage_info":{"prompt_tokens":14158,"completion_tokens":38,"total_tokens":14196,"cached_tokens":13312,"cost":0.000130764}}
[1970-01-01 0:00:00.000Z] [INFO] Модель openai/gpt-oss-20b, запрос 2: успешно 1/1; время (мс): p50=1611.16, p95=1611.16, p99=1611.16, avg=1611.16
[1970-01-01 0:00:00.000Z] [INFO] Расход токенов (avg): входных=14158, выходных=38, кэшировано=13312, всего=14196
[1970-01-01 0:00:00.000Z] [INFO] Затрачено $ на запрос (avg): чистый промпт=0, где применимо кэширование=0.000130764
[1970-01-01 0:00:04.898Z] [INFO] Тест закончен в четверг, 1 января 1970 г. в 0:00:04
[1970-01-01 0:00:04.898Z] [INFO] Времени затрачено: 00:00:04.898
```
