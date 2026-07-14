# Автоматическая публикация AgentBlade через GitLab CI/CD

Pipeline из `.gitlab-ci.yml` запускается после изменения защищённой ветки `main` и выполняет три шага:

1. собирает backend и frontend и проверяет worker;
2. собирает единый production-образ и отправляет его в `registry.agentblade.ru` с тегами commit SHA и `production`;
3. последовательно обновляет сервисы Docker Swarm и проверяет `https://agent.agentblade.ru/api/health`.

Если обновление сервиса или health-check завершается ошибкой, скрипт запускает rollback уже обновлённых сервисов. PostgreSQL, Redis и Docker volumes pipeline не изменяет.

## 1. Создать Project Runner в GitLab

Откройте проект `root/agentblade` в GitLab:

`Settings` → `CI/CD` → `Runners` → `New project runner`

Параметры runner:

- tag: `agentblade-prod`;
- `Run untagged jobs`: выключено;
- `Protected`: включено;
- runner должен быть закреплён только за проектом AgentBlade.

После создания GitLab покажет временный authentication token вида `glrt-...`.

## 2. Установить runner на Swarm manager

Команды выполняются на сервере `aleks@192.168.1.62`, на manager-узле `abserver`:

```bash
docker volume create gitlab-runner-config

docker run -d \
  --name gitlab-runner \
  --restart always \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v gitlab-runner-config:/etc/gitlab-runner \
  gitlab/gitlab-runner:alpine

docker exec -it gitlab-runner gitlab-runner register \
  --non-interactive \
  --url "https://gitlab.agentblade.ru" \
  --token "glrt-REPLACE_ME" \
  --executor "docker" \
  --docker-image "docker:27-cli" \
  --docker-volumes "/var/run/docker.sock:/var/run/docker.sock" \
  --description "agentblade-production"

docker exec gitlab-runner gitlab-runner verify
```

Доступ к `/var/run/docker.sock` фактически даёт runner административные права на production Docker. Поэтому этот runner нельзя использовать для незащищённых веток или других проектов. Pipeline намеренно запускается только для default-ветки.

## 3. Добавить переменные CI/CD

В `Settings` → `CI/CD` → `Variables` добавьте:

- `REGISTRY_USER` — логин от `registry.agentblade.ru`;
- `REGISTRY_PASSWORD` — пароль от registry.

Для обеих переменных включите `Masked` и `Protected`. Environment scope оставьте `All (*)`, потому что переменные нужны не только deploy job, но и job сборки образа.

## 4. Защитить production-ветку

В `Settings` → `Repository` → `Protected branches` защитите `main`. Разрешите merge и прямой push только доверенным Maintainer-пользователям.

После merge ветки `agnet_online` в `main` pipeline запустится автоматически. Статус будет виден в `Build` → `Pipelines`, а deployment — в `Operate` → `Environments`.

## Обновление приложения

Обычный цикл публикации:

```bash
git checkout agnet_online
git pull
# внести изменения и создать commit
git push gitlab agnet_online
```

После проверки создайте Merge Request `agnet_online` → `main`. Merge запускает сборку и публикацию production автоматически.
