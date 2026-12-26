# Test fixtures

**For tests only. Never trust these anywhere else.**

- `ca.pem`: a self-signed test CA. Its private key was thrown away after signing, so nothing else can be signed
  with it.
- `server.pem` / `server.key`: a server certificate for `localhost`, `127.0.0.1` and `::1`, signed by the test CA
  and valid for 100 years. The engine's TLS tests serve it from a local HTTPS server.

Recreate them with OpenSSL (see the commit that added this folder) if they ever need to change.
