# SmartCut Production Release

Production builds must be created with `scripts/build-production.ps1`.

Required:
- `SMARTCUT_RELEASE_CHANNEL=production`
- `LICENSE_SERVER_URL` must not be localhost
- `SMARTCUT_LICENSE_PUBLIC_KEY` must be set
- `LICENSE_CHECK_INTERVAL_SECONDS=604800`
- `LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR=true`
- A code-signing certificate must be available by thumbprint or PFX

Never commit real certificate passwords, `.pfx` files, or production private keys.
