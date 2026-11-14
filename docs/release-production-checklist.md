# Production Release Checklist

- [ ] Production license server deployed.
- [ ] `/health` returns `{ "ok": true }`.
- [ ] Production Ed25519 public key is available.
- [ ] Production app build uses non-local `LICENSE_SERVER_URL`.
- [ ] Verify period is `604800` seconds.
- [ ] Fail-closed is enabled.
- [ ] Code signing certificate is installed or PFX path is available.
- [ ] `scripts/build-production.ps1` completes.
- [ ] `scripts/verify-release.ps1` completes.
- [ ] MSI signature is valid.
- [ ] NSIS setup signature is valid.
- [ ] Release manifest archived.

## Production Health Checks

```powershell
Invoke-RestMethod "$env:LICENSE_SERVER_URL/health"
```

Expected:

```json
{"ok":true}
```
