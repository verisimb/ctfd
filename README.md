# Web Security Mini CTF

This repository holds a Coolify-ready CTFd Docker Compose stack and five live Web Security target services (`c1` through `c5`) for intermediate software developers.

## Deploy on Coolify

1. Push this repository to a Git host connected to your Coolify instance.
2. Create a new Docker Compose resource in Coolify pointing to this repository and [docker-compose.yml](docker-compose.yml).
3. Add `CTFD_SECRET_KEY`, `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, and `FLAG_C1` through `FLAG_C5` in the Coolify Environment Variables tab using unique values, matching [.env.example](.env.example).
4. In the Coolify service configuration, assign a public `https://` domain on port `8000` for `ctfd` (such as `https://ctf.veryyyy.com`) and for each challenge service `c1` through `c5` (such as `https://c1.ctf.veryyyy.com` through `https://c5.ctf.veryyyy.com`). Leave `db` and `cache` with no domain.
5. Deploy the stack and open your `ctfd` domain to complete setup and configure matching flags and target links in CTFd Admin.

## Challenge services and specifications

Each directory under `challenges/` contains a `challenge.yml` metadata file, a `README.md` specification, and a runnable container in `app/`.

- `c1` [01 JWT algorithm validation](challenges/01-jwt-algorithm-confusion/README.md)
- `c2` [02 Tenant isolation](challenges/02-idor-tenant-isolation/README.md)
- `c3` [03 URL fetch boundary](challenges/03-ssrf-metadata-boundary/README.md)
- `c4` [04 Concurrent balance state](challenges/04-race-condition-balance/README.md)
- `c5` [05 Configuration merge](challenges/05-prototype-pollution-config/README.md)
