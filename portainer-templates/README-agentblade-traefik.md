# AgentBlade: публикация через Portainer и Traefik

Готовый production stack для `https://agent.agentblade.ru`: `portainer-templates/agentblade-traefik-stack.yml`.

## Архитектура

- Traefik принимает HTTPS-запросы на одном домене.
- `https://<домен>/api/*` направляется в `api:4000`.
- остальные запросы направляются в `web:3000`.
- PostgreSQL, Redis, worker, sandbox и browser MCP доступны только во внутренней overlay-сети.
- Ollama остается на отдельном компьютере в локальной сети.
- данные хранятся во внутренних Docker named volumes.

## 1. Подготовить DNS и роутер

1. Создать DNS-запись домена, например `agent.agentblade.ru`, на внешний IP домашней сети.
2. Пробросить TCP-порты `80` и `443` роутера на сервер с Traefik.
3. Если внешний IP меняется, настроить DDNS.

## 2. Подготовить Docker Swarm

Stack рассчитан на уже работающий Swarm и внешнюю overlay-сеть Traefik:

```bash
docker network ls
docker node ls
```

По умолчанию используются:

- hostname узла: `abserver`;
- сеть: `traefik-public`;
- HTTPS entrypoint: `websecure`;
- ACME resolver: `letsencrypt`.

Имена можно изменить переменными Portainer.

## 3. Хранилище данных

Stack автоматически создаст три Docker named volume:

- `postgres-data` — база PostgreSQL;
- `redis-data` — очередь Redis;
- `workspaces` — файлы проектов, общие для API, worker и sandbox.

Создавать `/srv/agentblade` вручную не требуется. Фактические имена получат префикс имени Portainer stack, например `agentblade_postgres-data`. Для резервного копирования необходимо сохранять PostgreSQL и volume `workspaces`.

## 4. Опубликовать универсальный Docker-образ

Все роли приложения находятся в одном образе `agentblade`. Portainer запускает этот образ несколько раз с командами `web`, `api`, `worker`, `sandbox` и `browser-mcp`. Образ и его слои скачиваются на сервер один раз.

Локальная сборка и отправка в собственный registry:

```bash
docker login registry.agentblade.ru
REGISTRY_PREFIX=registry.agentblade.ru IMAGE_TAG=local_llm \
  docker compose -f docker-compose.images.yml build
REGISTRY_PREFIX=registry.agentblade.ru IMAGE_TAG=local_llm \
  docker compose -f docker-compose.images.yml push
```

Значение `REGISTRY_PREFIX` не должно включать имя образа: итоговый адрес будет `REGISTRY_PREFIX/agentblade:IMAGE_TAG`.

Workflow `.github/workflows/publish-production-images.yml` собирает тот же один образ после push в `local_llm` или `main`. По умолчанию публикуется `registry.agentblade.ru/agentblade:<tag>`. В GitHub необходимо создать:

- variable `DOCKER_REGISTRY` — `registry.agentblade.ru` (можно не создавать, это значение по умолчанию);
- variable `DOCKER_IMAGE_REPOSITORY` — `agentblade` (можно не создавать);
- secret `DOCKER_REGISTRY_USERNAME`;
- secret `DOCKER_REGISTRY_PASSWORD`.

Итоговый адрес образа: `registry.agentblade.ru/agentblade:local_llm`.

Workflow публикует multi-platform manifest для `linux/amd64` и `linux/arm64`, поэтому Portainer автоматически скачает вариант под архитектуру домашнего сервера. Локальная команда `docker compose build` собирает только вариант под архитектуру текущего компьютера.

Приватный registry необходимо добавить в Portainer в разделе **Registries**, чтобы Swarm мог скачать образ.

Если registry доступен только в домашней локальной сети, GitHub-hosted runner не сможет отправить в него образ. В этом случае использовать приведенные выше локальные команды либо подключить self-hosted GitHub runner на домашнем сервере. Для registry без HTTPS адрес также потребуется добавить в `insecure-registries` Docker daemon на машине сборки и на каждом Swarm-узле.

## 5. Создать Stack в Portainer

В Portainer открыть **Stacks → Add stack → Git repository**:

- Repository URL: URL данного Git-репозитория;
- Repository reference: `refs/heads/local_llm`;
- Compose path: `portainer-templates/agentblade-traefik-stack.yml`.

Добавить переменные окружения:

| Переменная | Пример / назначение |
|---|---|
| `NODE_HOSTNAME` | `abserver` |
| `REGISTRY_PREFIX` | `registry.agentblade.ru` |
| `IMAGE_TAG` | `local_llm` |
| `POSTGRES_PASSWORD` | сложный пароль БД |
| `JWT_SECRET` | случайная строка не короче 32 байт |
| `INTERNAL_API_TOKEN` | отдельная случайная строка |
| `ADMIN_EMAIL` | логин администратора |
| `ADMIN_PASSWORD` | сложный пароль администратора |
| `OLLAMA_LLM_BASE_URL` | `http://192.168.1.62:11434/v1` |
| `OLLAMA_BASE_URL` | `http://192.168.1.62:11434` |

Секреты можно создать командой:

```bash
openssl rand -hex 32
```

Если в Traefik используются другие имена, также установить `TRAEFIK_NETWORK`, `TRAEFIK_ENTRYPOINT` и `TRAEFIK_CERTRESOLVER`.

## 6. Проверить Ollama

Ollama должен слушать не только `127.0.0.1`, а LAN-интерфейс, и порт `11434` должен быть доступен домашнему серверу:

```bash
curl http://192.168.1.62:11434/api/tags
```

В настройках проекта сохранен собственный Base URL модели. Он имеет приоритет над переменной окружения worker. После переноса открыть настройки проекта и указать фактический адрес Ollama, модель `qwen2.5-coder:1.5b` и нужные параметры контекста/температуры.

## 7. Проверка после Deploy

```bash
curl -I https://agent.agentblade.ru
curl https://agent.agentblade.ru/api/health
```

В Portainer проверить, что все сервисы имеют состояние `1/1`. При первой публикации API дождется PostgreSQL и применит Prisma schema автоматически.

## Перенос существующего проекта

Новый stack создает пустую production-базу. Текущий проект, workflow, сообщения и настройки моделей автоматически в нее не попадут. Есть два варианта:

1. сначала развернуть чистую базу и заново создать проект через интерфейс;
2. перед переключением домена сделать `pg_dump` локальной PostgreSQL и восстановить его в production PostgreSQL.

Локальные файлы проекта также нужно перенести в named volume `workspaces`. Перед переносом базы и файлов следует остановить worker, чтобы во время копирования не создавались новые задачи и сообщения.
