# Copy this file to a private location outside git before filling values.
# Do not commit real secrets or certificate passwords.

$env:SMARTCUT_RELEASE_CHANNEL = 'production'
$env:LICENSE_SERVER_URL = 'https://license.example.com'
$env:SMARTCUT_LICENSE_PUBLIC_KEY = '<base64-ed25519-public-key>'
$env:LICENSE_CHECK_INTERVAL_SECONDS = '604800'
$env:LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR = 'true'

# Choose one signing mode:
# 1) Cert store thumbprint:
$env:SMARTCUT_SIGN_CERT_THUMBPRINT = '<windows-cert-thumbprint>'

# 2) PFX file:
$env:SMARTCUT_SIGN_PFX_PATH = 'C:\secure\smartcut-code-signing.pfx'
$env:SMARTCUT_SIGN_PFX_PASSWORD = '<pfx-password>'

$env:SMARTCUT_TIMESTAMP_URL = 'http://timestamp.digicert.com'
