# GitLab on `abserver`

This stack is intended for Docker Swarm + Portainer + Traefik, but without
cross-node failover for GitLab data.

Key points:

- GitLab is pinned to `node.hostname == abserver`.
- Data is stored on the host via bind mounts under `/srv/gitlab`.
- Traefik terminates TLS on `gitlab.agentblade.ru`.
- Git over SSH is exposed on port `2224`.
- GitLab Runner runs on `abserver` and stores its configuration in the
  `gitlab-runner-config` named volume.
- Runner has access to `/var/run/docker.sock`, so it can build images and
  update the production Docker Swarm.

Before deploying, create directories on `abserver`:

```bash
sudo mkdir -p /srv/gitlab/config /srv/gitlab/logs /srv/gitlab/data
sudo chown -R root:root /srv/gitlab
```

After first startup, the initial root password is inside the container:

```bash
docker exec -it $(docker ps --filter name=gitlab_gitlab -q | head -n 1) cat /etc/gitlab/initial_root_password
```

Login:

- user: `root`
- password: value from `/etc/gitlab/initial_root_password`

## Register the production runner

In GitLab open the AgentBlade project and go to:

`Settings` → `CI/CD` → `Runners` → `New project runner`

Create a protected project runner with:

- tag: `agentblade-prod`;
- `Run untagged jobs`: disabled;
- `Protected`: enabled;
- locked to the AgentBlade project.

After deploying or updating the stack, find the runner task container on
`abserver`:

```bash
docker ps --filter name=gitlab-runner
```

Register it once using the temporary authentication token shown by GitLab:

```bash
RUNNER_CONTAINER_ID="$(docker ps --filter name=gitlab-runner -q | head -n 1)"

docker exec -it "$RUNNER_CONTAINER_ID" gitlab-runner register \
  --non-interactive \
  --url "https://gitlab.agentblade.ru" \
  --token "glrt-REPLACE_ME" \
  --executor "docker" \
  --docker-image "docker:27-cli" \
  --docker-volumes "/var/run/docker.sock:/var/run/docker.sock" \
  --description "agentblade-production"

docker exec "$RUNNER_CONTAINER_ID" gitlab-runner verify
```

The registration is preserved in the named volume when the stack is restarted
or updated. Do not place the `glrt-...` token directly in the stack file.

Access to `/var/run/docker.sock` gives CI jobs administrative access to the
production Docker host. Use this runner only for protected AgentBlade branches.
