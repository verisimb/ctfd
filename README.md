# Web Security Mini CTF

This repository holds a Coolify-ready CTFd Docker Compose stack and five Web Security challenge specifications for intermediate software developers.

## Deploy on Coolify

1. Push this repository to a Git host connected to your Coolify instance.
2. Create a new Docker Compose resource in Coolify pointing to this repository and [docker-compose.yml](docker-compose.yml).
3. Add `CTFD_SECRET_KEY`, `MYSQL_PASSWORD`, and `MYSQL_ROOT_PASSWORD` in the Coolify Environment Variables tab using unique random values, matching [.env.example](.env.example).
4. In the Coolify service configuration for `ctfd`, assign your public domain (for example `https://ctf.example.com`) so Traefik routes HTTPS traffic to container port `8000`.
5. Deploy the stack and open your assigned domain to complete the initial CTFd admin setup.

## Challenge specifications

Each directory under `challenges/` contains a `challenge.yml` metadata file and a `README.md` specification.

- [01 JWT algorithm validation](challenges/01-jwt-algorithm-confusion/README.md)
- [02 Tenant isolation](challenges/02-idor-tenant-isolation/README.md)
- [03 URL fetch boundary](challenges/03-ssrf-metadata-boundary/README.md)
- [04 Concurrent balance state](challenges/04-race-condition-balance/README.md)
- [05 Configuration merge](challenges/05-prototype-pollution-config/README.md)

## Import challenges into CTFd

Before importing a challenge, replace `<conceptual_placeholder>` in its `challenge.yml` `flags` list with your event flag string and set its point value in the CTFd admin panel. You can install `ctfcli` and run `ctf challenge add <path>` followed by `ctf challenge install <path>`, or create each entry manually in the CTFd admin interface.
