# Deploy

The app deploys itself from GitHub Actions on every push to `main`.

## One manual step

1. Open the GitHub repo: Settings -> Secrets and variables -> Actions.
2. Add a repository secret named `CLOUDFLARE_API_TOKEN`.
3. Use a Cloudflare API token with `Workers Scripts: Edit` and `D1: Edit` for account `7bcec9394d2d9f6e4ab7030649930609`.

After that, push to `main`. The workflow installs dependencies, typechecks, tests, builds, applies D1 migrations, and deploys the Worker. No token is stored in the repo.
